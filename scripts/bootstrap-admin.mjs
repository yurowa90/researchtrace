import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import hosting from "../.openai/hosting.json" with { type: "json" };

const literal = (value) => "'" + value.replaceAll("'", "''") + "'";

// Generates a reviewable, single-statement change. It never opens a database,
// invokes Wrangler, creates an account, or changes an existing administrator.
export function createBootstrapSql(input) {
  if (!input || typeof input !== "object" || Array.isArray(input))
    throw new Error("설정 JSON 객체가 필요합니다.");
  for (const key of ["userId", "identityId", "identityRevision"]) {
    if (!Number.isSafeInteger(input[key]) || input[key] < 1)
      throw new Error(`${key}는 실제 로그인 행의 양의 정수여야 합니다.`);
  }
  for (const [key, max] of [
    ["siteId", 200],
    ["subject", 512],
    ["email", 320],
  ]) {
    if (
      typeof input[key] !== "string" ||
      !input[key] ||
      input[key].length > max ||
      /[\u0000-\u001f\u007f]/.test(input[key]) ||
      input[key] !== input[key].trim()
    )
      throw new Error(`${key} 값을 확인하세요.`);
  }
  if (input.siteId !== hosting.project_id)
    throw new Error("이 저장소의 기준 사이트와 일치하는 로그인만 초기화할 수 있습니다.");
  if (input.email !== input.email.toLowerCase() || !/^[^\s@]+@[^\s@]+$/.test(input.email))
    throw new Error("조회한 소문자 이메일을 정확히 입력하세요.");
  const { userId, identityId, identityRevision } = input;
  return `-- TRACE first administrator bootstrap. Review against the authenticated
-- home-site login and keep the execution result in the operator audit record.
-- A zero-row result means a guard failed: inspect, never remove the guards.
-- Run only on the home site's legacy D1 database, before Google migration.
UPDATE users
SET role = 'admin', status = 'approved'
WHERE id = ${userId}
  AND auth_user_id = ${literal(input.subject)}
  AND email = ${literal(input.email)}
  AND role = 'student' AND status = 'pending'
  AND NOT EXISTS (SELECT 1 FROM users WHERE role = 'admin')
  AND NOT EXISTS (SELECT 1 FROM students WHERE user_id = ${userId})
  AND NOT EXISTS (SELECT 1 FROM storage_connection WHERE state <> 'legacy')
  AND EXISTS (
    SELECT 1 FROM school_identities
    WHERE id = ${identityId} AND user_id = ${userId}
      AND site_id = ${literal(input.siteId)}
      AND subject = ${literal(input.subject)}
      AND email = ${literal(input.email)}
      AND revision = ${identityRevision}
      AND portal_mode IN ('unified', 'admin')
      AND status = 'approved' AND source = 'legacy'
  )
RETURNING id, role, status;
`;
}

function main(args) {
  if (args.length !== 4 || args[0] !== "--input" || args[2] !== "--output")
    throw new Error(
      "사용법: node scripts/bootstrap-admin.mjs --input 비공개-설정.json --output 검토할-SQL.sql",
    );
  const sql = createBootstrapSql(JSON.parse(readFileSync(args[1], "utf8")));
  writeFileSync(args[3], sql, { flag: "wx", mode: 0o600 });
  console.log("검토용 SQL 파일을 생성했습니다. 데이터베이스 변경은 실행하지 않았습니다.");
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  try {
    main(process.argv.slice(2));
  } catch (error) {
    console.error(error instanceof Error ? error.message : "SQL 생성에 실패했습니다.");
    process.exitCode = 1;
  }
}
