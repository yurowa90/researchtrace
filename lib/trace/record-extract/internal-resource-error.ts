// Provenance never dispatches through mutable collection prototypes after load.
const ResourceWeakMap = WeakMap,
  ResourceWeakSet = WeakSet,
  ResourceError = Error,
  resourceApply = Reflect.apply,
  resourceMapGet = WeakMap.prototype.get,
  resourceMapSet = WeakMap.prototype.set,
  resourceMapHas = WeakMap.prototype.has,
  resourceMapDelete = WeakMap.prototype.delete,
  resourceSetAdd = WeakSet.prototype.add,
  resourceSetHas = WeakSet.prototype.has;

// A producer owns only errors it creates. No operation can mark a caller error.
export type InternalFailureSink = (error: unknown, resource: boolean) => void;
export function createInternalResourceProducer() {
  const errors = new ResourceWeakSet<object>();
  return {
    createError(): Error {
      const error = new ResourceError("PDF_RASTER_LIMIT");
      resourceApply(resourceSetAdd, errors, [error]);
      return error;
    },
    owns(error: unknown): boolean {
      return (
        ((typeof error === "object" && error !== null) || typeof error === "function") &&
        resourceApply(resourceSetHas, errors, [error])
      );
    },
  };
}

type NativeChannel = {
  producer: ReturnType<typeof createInternalResourceProducer>;
  report(error: unknown): void;
};
const nativeChannels = new ResourceWeakMap<object, NativeChannel>();
// Glyph registers its fresh, still-private context before external render runs.
// Native initialization consumes the sole claim. Neither error properties nor
// a caller-supplied scope can connect another context to this observation.
export function registerOwnedNativeFailureChannel(context: object, sink: InternalFailureSink) {
  if (resourceApply(resourceMapHas, nativeChannels, [context]))
    throw new ResourceError("PDF_GLYPH_INK_NOT_VERIFIED");
  const producer = createInternalResourceProducer();
  let live = true;
  const channel: NativeChannel = {
    producer,
    report(error) {
      if (live) sink(error, producer.owns(error));
    },
  };
  resourceApply(resourceMapSet, nativeChannels, [context, channel]);
  return () => {
    live = false;
    if (resourceApply(resourceMapGet, nativeChannels, [context]) === channel)
      resourceApply(resourceMapDelete, nativeChannels, [context]);
  };
}
export function claimOwnedNativeFailureChannel(context: object): NativeChannel | undefined {
  const channel = resourceApply(resourceMapGet, nativeChannels, [context]) as
    NativeChannel | undefined;
  resourceApply(resourceMapDelete, nativeChannels, [context]);
  return channel;
}

// Compatibility for unscoped diagnostics. These errors never belong to a native
// channel or a bridge invocation and cannot authenticate a glyph failure.
const legacyProducer = createInternalResourceProducer();
export function createInternalResourceError(): Error {
  return legacyProducer.createError();
}
export function isInternalResourceError(error: unknown): boolean {
  return legacyProducer.owns(error);
}
