import { createHash } from "node:crypto";
import {
  closeSync,
  existsSync,
  lstatSync,
  mkdirSync,
  openSync,
  readFileSync,
  readdirSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { basename, dirname, join, relative, resolve, sep } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath, pathToFileURL } from "node:url";
import { getTableColumns, getTableName } from "drizzle-orm";
import { auditSchoolData } from "../lib/school-audit.ts";
import { schoolTables, tableColumns, tableNames } from "../lib/school-tables.ts";
import { readVerifiedSchoolBackup } from "../lib/verify-school-backup.ts";

const projectRoot = realpathSync(fileURLToPath(new URL("../", import.meta.url)));
const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");
const quote = (name) => `"${name.replaceAll('"', '""')}"`;
const isRecord = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const sameKeys = (value, keys) =>
  isRecord(value) && Object.keys(value).sort().join("\0") === [...keys].sort().join("\0");
function requireRecovery(condition, code, message) {
  if (!condition) throw Object.assign(new Error(message), { recoveryCode: code });
}

function validateContract(data) {
  requireRecovery(
    sameKeys(data, ["format", "capturedAt", "storage", "revision", "columns", "tables"]),
    "schema",
    "학교 데이터의 최상위 항목이 현재 백업 형식과 다릅니다.",
  );
  requireRecovery(
    ["legacy", "google"].includes(data.storage) &&
      typeof data.capturedAt === "string" &&
      Number.isFinite(Date.parse(data.capturedAt)) &&
      (data.revision === null || (Number.isSafeInteger(data.revision) && data.revision >= 0)),
    "schema",
    "백업 기준 정보가 올바르지 않습니다.",
  );
  requireRecovery(
    sameKeys(data.tables, tableNames) && sameKeys(data.columns, tableNames),
    "schema",
    "현재 스키마의 전체 학교 테이블이 필요합니다. 알 수 없는 테이블은 복원하지 않습니다.",
  );
  for (const name of tableNames) {
    requireRecovery(
      JSON.stringify(data.columns[name]) === JSON.stringify(tableColumns[name]) &&
        Array.isArray(data.tables[name]),
      "schema",
      `테이블 ${name}의 컬럼 목록이 현재 스키마와 다릅니다.`,
    );
    const columns = getTableColumns(schoolTables[name]);
    for (const row of data.tables[name]) {
      requireRecovery(
        sameKeys(row, tableColumns[name]),
        "schema",
        `테이블 ${name}의 행에 누락되거나 알 수 없는 컬럼이 있습니다.`,
      );
      for (const [key, column] of Object.entries(columns)) {
        const value = row[key];
        const valid =
          value === null
            ? !column.notNull
            : column.dataType === "number"
              ? typeof value === "number" &&
                Number.isFinite(value) &&
                (column.getSQLType() !== "integer" || Number.isSafeInteger(value))
              : typeof value === column.dataType;
        requireRecovery(valid, "schema", `테이블 ${name}의 ${key} 값 형식이 올바르지 않습니다.`);
      }
    }
  }
}

// Stable across physical SQLite row order, while preserving every column value.
function tablesDigest(tables) {
  return hash(
    JSON.stringify(
      tableNames.map((name) => [
        name,
        tables[name].map((row) => JSON.stringify(tableColumns[name].map((key) => row[key]))).sort(),
      ]),
    ),
  );
}

function readTables(database) {
  return Object.fromEntries(
    tableNames.map((name) => {
      const columns = Object.entries(getTableColumns(schoolTables[name]));
      const fields = columns
        .map(([key, column]) => `${quote(column.name)} AS ${quote(key)}`)
        .join(", ");
      const rows = database
        .prepare(`SELECT ${fields} FROM ${quote(getTableName(schoolTables[name]))}`)
        .all();
      return [
        name,
        rows.map((row) =>
          Object.fromEntries(
            columns.map(([key, column]) => [
              key,
              row[key] === null ? null : column.mapFromDriverValue(row[key]),
            ]),
          ),
        ),
      ];
    }),
  );
}

function checkDatabase(database, expectedDigest) {
  requireRecovery(
    database.prepare("PRAGMA foreign_key_check").all().length === 0,
    "foreign_key",
    "복구 DB의 외래키 검사가 실패했습니다.",
  );
  const integrity = database.prepare("PRAGMA integrity_check").all();
  requireRecovery(
    integrity.length === 1 && Object.values(integrity[0])[0] === "ok",
    "integrity",
    "복구 DB 무결성 검사가 실패했습니다.",
  );
  requireRecovery(
    database.prepare("SELECT count(*) AS count FROM storage_connection").get().count === 0,
    "secrets",
    "복구 DB에 연결 설정이 포함되어 있습니다.",
  );
  const restored = readTables(database);
  requireRecovery(
    tablesDigest(restored) === expectedDigest,
    "readback",
    "복구 DB를 다시 읽은 값이 백업 데이터와 다릅니다.",
  );
  requireRecovery(
    auditSchoolData(restored).errorCount === 0,
    "audit",
    "복구 DB의 자료 연결 점검이 실패했습니다.",
  );
}

export async function rehearseBackup(archivePath, destinationPath) {
  requireRecovery(
    typeof archivePath === "string" && typeof destinationPath === "string",
    "usage",
    "백업 ZIP과 새 출력 디렉터리를 지정하세요.",
  );
  const source = resolve(archivePath),
    requestedDestination = resolve(destinationPath);
  // Resolve the existing parent, then exclusively create only its new child.
  const destination = join(
    realpathSync(dirname(requestedDestination)),
    basename(requestedDestination),
  );
  const relativeDestination = relative(projectRoot, destination);
  requireRecovery(
    relativeDestination.startsWith(".." + sep) || relativeDestination === "..",
    "destination",
    "복구 사본은 저장소 밖의 새 비공개 디렉터리에 만드세요.",
  );
  requireRecovery(
    !destination.split(sep).some((part) => [".wrangler", ".git", "node_modules"].includes(part)),
    "destination",
    "실행 환경이나 저장소 내부를 복구 대상으로 사용할 수 없습니다.",
  );
  requireRecovery(
    !existsSync(destination),
    "destination",
    "출력 디렉터리가 이미 있습니다. 기존 자료는 덮어쓰지 않습니다.",
  );
  const sourceStat = lstatSync(source);
  requireRecovery(
    sourceStat.isFile() && sourceStat.size >= 22 && sourceStat.size <= 251 * 1024 * 1024,
    "archive",
    "251MB 이하의 로컬 백업 ZIP 일반 파일을 지정하세요.",
  );
  let verified;
  try {
    verified = await readVerifiedSchoolBackup(readFileSync(source));
  } catch {
    throw Object.assign(new Error("백업 ZIP의 구조·파일 개수·해시 검증이 실패했습니다."), {
      recoveryCode: "archive",
    });
  }
  const { data, manifest, entries, summary } = verified;
  validateContract(data);
  const audit = auditSchoolData(data.tables);
  requireRecovery(
    audit.errorCount === 0,
    "audit",
    `자료 연결 점검 오류 ${audit.errorCount}개: ${[...new Set(audit.issues.filter((issue) => issue.severity === "error").map((issue) => issue.code))].join(", ")}`,
  );
  for (const file of manifest.files)
    requireRecovery(
      /^original-\d+\.[a-z0-9]{1,8}$/i.test(file.name),
      "archive",
      "원본 파일의 보관 이름이 올바르지 않습니다.",
    );
  const expectedDigest = tablesDigest(data.tables);
  const migrations = readdirSync(join(projectRoot, "drizzle"))
    .filter((name) => /^\d+_[\w-]+\.sql$/.test(name))
    .sort();
  requireRecovery(migrations.length > 0, "migrations", "현재 SQL 마이그레이션을 찾을 수 없습니다.");

  let created = false,
    database;
  try {
    mkdirSync(destination, { mode: 0o700 });
    created = true;
    const databasePath = join(destination, "school.sqlite");
    closeSync(openSync(databasePath, "wx", 0o600));
    database = new DatabaseSync(databasePath);
    database.exec("PRAGMA foreign_keys=ON; BEGIN; PRAGMA defer_foreign_keys=ON;");
    for (const migration of migrations)
      database.exec(readFileSync(join(projectRoot, "drizzle", migration), "utf8"));
    for (const name of tableNames) {
      const columns = Object.entries(getTableColumns(schoolTables[name]));
      const statement = database.prepare(
        `INSERT INTO ${quote(getTableName(schoolTables[name]))} (${columns.map(([, col]) => quote(col.name)).join(", ")}) VALUES (${columns.map(() => "?").join(", ")})`,
      );
      for (const row of data.tables[name])
        statement.run(
          ...columns.map(([key, column]) =>
            row[key] === null ? null : column.mapToDriverValue(row[key]),
          ),
        );
    }
    checkDatabase(database, expectedDigest);
    database.exec("COMMIT");
    database.close();
    database = new DatabaseSync(databasePath, { readOnly: true });
    checkDatabase(database, expectedDigest);
    database.close();
    database = undefined;

    const writePrivate = (path, bytes) => writeFileSync(path, bytes, { flag: "wx", mode: 0o600 });
    writePrivate(join(destination, "school-data.json"), entries.get("school-data.json"));
    mkdirSync(join(destination, "originals"), { mode: 0o700 });
    const originals = manifest.files.map((file) => {
      const filePath = join(destination, "originals", file.name);
      writePrivate(filePath, entries.get(file.name));
      requireRecovery(
        hash(readFileSync(filePath)) === file.sha256,
        "readback",
        "디스크에 기록한 원본 파일의 해시가 다릅니다.",
      );
      return {
        objectKey: file.objectKey,
        path: `originals/${file.name}`,
        originalName: file.originalName,
        sizeBytes: file.sizeBytes,
        sha256: file.sha256,
      };
    });
    writePrivate(
      join(destination, "originals-index.json"),
      JSON.stringify(originals, null, 2) + "\n",
    );
    const report = {
      format: "trace-backup-rehearsal-v1",
      verifiedAt: new Date().toISOString(),
      ...summary,
      tablesSha256: expectedDigest,
      migrations,
      integrity: "ok",
      foreignKeys: "ok",
      readback: "ok",
      audit,
      productionModified: false,
    };
    // A report exists only after the database and every original have passed.
    writePrivate(join(destination, "recovery-report.json"), JSON.stringify(report, null, 2) + "\n");
    return report;
  } catch (error) {
    try {
      database?.close();
    } catch {
      /* The connection may already be closed. */
    }
    if (created) rmSync(destination, { recursive: true, force: true });
    throw error;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    requireRecovery(
      process.argv.length === 4,
      "usage",
      "사용법: pnpm backup:rehearse /비공개/백업.zip /비공개/새-복구-디렉터리",
    );
    const report = await rehearseBackup(process.argv[2], process.argv[3]);
    console.log(
      JSON.stringify({
        status: "verified",
        tables: report.tableCount,
        rows: report.rowCount,
        originals: report.fileCount,
        warnings: report.audit.warningCount,
        productionModified: false,
      }),
    );
  } catch (error) {
    // Avoid exposing row values, SQL parameters or original names in logs.
    console.error(
      error.recoveryCode
        ? `${error.recoveryCode}: ${error.message}`
        : "복구 연습 실패: 로컬 파일 접근 권한과 SQLite 실행 환경을 확인하세요.",
    );
    process.exitCode = 1;
  }
}
