// TEST ONLY: constructor observation, not native font validation.
export function syntheticFontRealm({ nativeError } = {}) {
  const calls = [];
  class NativeFontFace {
    constructor(family, source, descriptors = {}) {
      calls.push({ family, source, descriptors, newTarget: new.target, args: [...arguments] });
      if (nativeError) throw nativeError;
      this.family = String(family);
      this.status = "loaded";
      this.style = descriptors.style ?? "normal";
      this.weight = descriptors.weight ?? "normal";
      this.stretch = descriptors.stretch ?? "normal";
      this.loaded = Promise.resolve(this);
    }
    load() {
      return this.loaded;
    }
  }
  const view = {};
  Object.defineProperty(view, "FontFace", {
    value: NativeFontFace,
    writable: true,
    enumerable: false,
    configurable: true,
  });
  return { view, NativeFontFace, calls };
}
