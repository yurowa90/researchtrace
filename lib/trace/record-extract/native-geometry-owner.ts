import type { StrokeGeometry } from "./rect-clip-observer";
import type { ImageResourceTicket } from "./image-source-authority";

/** Internal native-call observation, never parser evidence or pixel coverage proof. */
export type NativeGeometryEvent = Readonly<{
  method: string;
  context: CanvasRenderingContext2D;
  args: readonly unknown[];
  source: Readonly<{
    operatorOrder: number;
    callOrdinal: number;
    kind: "geometry-fill" | "geometry-stroke" | "image";
  }> | null;
  geometry?: StrokeGeometry;
  imageTicket?: ImageResourceTicket;
}>;
const methods = [
  "fill",
  "stroke",
  "fillRect",
  "strokeRect",
  "clearRect",
  "drawImage",
  "putImageData",
] as const;
const reject = (): never => {
  throw new Error("PDF_GLYPH_INK_NOT_VERIFIED");
};
export function createNativeGeometryOwner(input: {
  context: CanvasRenderingContext2D;
  fail(): void;
  active(): boolean;
  verify(
    method: string,
    args: readonly unknown[],
  ): NonNullable<NativeGeometryEvent["source"]> & { readonly geometry?: StrokeGeometry };
  verifyImage?(args: readonly unknown[]): {
    source: Readonly<{ operatorOrder: number; callOrdinal: 0; kind: "image" }>;
    ticket: ImageResourceTicket;
  };
  beforeGeometry?(event: NativeGeometryEvent): unknown;
  afterGeometry?(event: NativeGeometryEvent, result: unknown): unknown;
}) {
  const { context } = input;
  const saved = new Map<string, PropertyDescriptor | undefined>();
  const installed = new Map<string, PropertyDescriptor>();
  const getTransform = context.getTransform;
  let order = -1,
    preamble = false;
  const assertStable = () => {
    try {
      for (const [method, expected] of installed) {
        const actual = Object.getOwnPropertyDescriptor(context, method);
        if (
          !actual ||
          actual.value !== expected.value ||
          actual.writable !== expected.writable ||
          actual.configurable !== expected.configurable ||
          actual.enumerable !== expected.enumerable
        )
          reject();
      }
    } catch {
      input.fail();
      reject();
    }
  };
  const checkPreamble = (method: string, receiver: unknown, args: readonly unknown[]) => {
    const t = Reflect.apply(getTransform, context, []);
    if (
      preamble ||
      order !== -1 ||
      method !== "fillRect" ||
      receiver !== context ||
      args.length !== 4 ||
      args[0] !== 0 ||
      args[1] !== 0 ||
      args[2] !== context.canvas.width ||
      args[3] !== context.canvas.height ||
      t.a !== 1 ||
      t.b !== 0 ||
      t.c !== 0 ||
      t.d !== 1 ||
      t.e !== 0 ||
      t.f !== 0 ||
      context.globalAlpha !== 1 ||
      context.globalCompositeOperation !== "source-over" ||
      context.filter !== "none" ||
      typeof context.fillStyle !== "string" ||
      !["#ffffff", "#fff", "white", "rgb(255, 255, 255)"].includes(context.fillStyle) ||
      !["rgba(0, 0, 0, 0)", "transparent", "#00000000"].includes(context.shadowColor)
    )
      reject();
    preamble = true;
  };
  const restore = () => {
    let ok = true;
    for (const [method, descriptor] of saved) {
      try {
        const actual = Object.getOwnPropertyDescriptor(context, method);
        const expected = installed.get(method);
        if (!expected || !actual || actual.value !== expected.value) {
          // A foreign replacement is not ours to overwrite. Still poison admission.
          ok = false;
          continue;
        }
        if (
          actual.configurable !== expected.configurable ||
          actual.enumerable !== expected.enumerable ||
          actual.writable !== expected.writable
        ) {
          // Integrity failure does not excuse leaving our recoverable wrapper installed.
          ok = false;
        }
        if (descriptor) Object.defineProperty(context, method, descriptor);
        else if (!Reflect.deleteProperty(context, method)) ok = false;
      } catch {
        ok = false;
      }
    }
    if (!ok) input.fail();
    return ok;
  };
  try {
    for (const method of methods) {
      const original = context[method];
      if (typeof original !== "function") reject();
      saved.set(method, Object.getOwnPropertyDescriptor(context, method));
      const wrapper = function (this: unknown, ...args: unknown[]) {
        let event: NativeGeometryEvent | undefined;
        try {
          assertStable();
          if (!input.active() || this !== context) reject();
          const image =
            order !== -1 && method === "drawImage" ? input.verifyImage?.(args) : undefined;
          const source =
            order === -1
              ? (checkPreamble(method, this, args), null)
              : method === "fill" || method === "stroke"
                ? input.verify(method, args)
                : image
                  ? image.source
                  : reject();
          const geometry = source && "geometry" in source ? source.geometry : undefined;
          if (source?.kind === "geometry-stroke" && !geometry) reject();
          event = Object.freeze({
            method,
            context,
            args: Object.freeze([...args]),
            source:
              source === null
                ? null
                : Object.freeze({
                    operatorOrder: source.operatorOrder,
                    callOrdinal: source.callOrdinal,
                    kind: source.kind,
                  }),
            ...(geometry ? { geometry } : {}),
            ...(image ? { imageTicket: image.ticket } : {}),
          });
          input.beforeGeometry?.(event);
          assertStable();
        } catch {
          input.fail();
        }
        let result: unknown;
        try {
          result = Reflect.apply(original, this, args);
        } catch (error) {
          input.fail();
          try {
            assertStable();
          } catch {
            /* already latched */
          }
          throw error;
        }
        try {
          assertStable();
          if (event && input.active()) {
            input.afterGeometry?.(event, result);
            assertStable();
          }
        } catch {
          input.fail();
        }
        return result;
      };
      const descriptor = {
        configurable: true,
        enumerable: saved.get(method)?.enumerable ?? false,
        writable: true,
        value: wrapper,
      };
      Object.defineProperty(context, method, descriptor);
      installed.set(method, descriptor);
    }
  } catch {
    input.fail();
    restore();
    reject();
  }
  return {
    beforeOperation(index: number) {
      assertStable();
      order = index;
    },
    assertStable,
    restore,
  };
}
