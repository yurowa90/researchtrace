"use client";

import { useState, type Dispatch, type SetStateAction } from "react";

/** Keep local state within one logical input, without an effect or stale-frame reset. */
export function useResettableState<T>(
  key: string,
  initialValue: T,
): [T, Dispatch<SetStateAction<T>>] {
  const [previousKey, setPreviousKey] = useState(key);
  const [value, setValue] = useState(initialValue);
  if (previousKey !== key) {
    setPreviousKey(key);
    setValue(() => initialValue);
    return [initialValue, setValue];
  }
  return [value, setValue];
}
