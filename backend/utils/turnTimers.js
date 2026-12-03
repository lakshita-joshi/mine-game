const turnTimers = new Map();
const sideShowTimers = new Map();
const disconnectTimers = new Map();
const variantChoiceTimers = new Map();

export const TURN_TIMEOUT_MS = 30000;
export const SIDE_SHOW_TIMEOUT_MS = 15000;
export const DISCONNECT_TIMEOUT_MS = 30000;
export const VARIANT_CHOICE_TIMEOUT_MS = 15000;

export function scheduleTurnTimeout(tableId, onTimeout) {
  clearTurnTimeout(tableId);
  const handle = setTimeout(onTimeout, TURN_TIMEOUT_MS);
  turnTimers.set(String(tableId), handle);
}

export function clearTurnTimeout(tableId) {
  const key = String(tableId);
  const existing = turnTimers.get(key);
  if (existing) clearTimeout(existing);
  turnTimers.delete(key);
}

export function scheduleSideShowTimeout(tableId, onTimeout) {
  clearSideShowTimeout(tableId);
  const handle = setTimeout(onTimeout, SIDE_SHOW_TIMEOUT_MS);
  sideShowTimers.set(String(tableId), handle);
}

export function clearSideShowTimeout(tableId) {
  const key = String(tableId);
  const existing = sideShowTimers.get(key);
  if (existing) clearTimeout(existing);
  sideShowTimers.delete(key);
}

export function scheduleVariantChoiceTimeout(tableId, onTimeout) {
  clearVariantChoiceTimeout(tableId);
  const handle = setTimeout(onTimeout, VARIANT_CHOICE_TIMEOUT_MS);
  variantChoiceTimers.set(String(tableId), handle);
}

export function clearVariantChoiceTimeout(tableId) {
  const key = String(tableId);
  const existing = variantChoiceTimers.get(key);
  if (existing) clearTimeout(existing);
  variantChoiceTimers.delete(key);
}

function disconnectKey(tableId, userId) {
  return `${String(tableId)}:${String(userId)}`;
}

export function scheduleDisconnectTimeout(tableId, userId, onTimeout) {
  clearDisconnectTimeout(tableId, userId);
  const key = disconnectKey(tableId, userId);
  const handle = setTimeout(() => {
    disconnectTimers.delete(key);
    return onTimeout();
  }, DISCONNECT_TIMEOUT_MS);
  disconnectTimers.set(key, handle);
}

export function clearDisconnectTimeout(tableId, userId) {
  const key = disconnectKey(tableId, userId);
  const existing = disconnectTimers.get(key);
  if (existing) clearTimeout(existing);
  disconnectTimers.delete(key);
}

export function clearAllDisconnectTimeoutsForTable(tableId) {
  const prefix = `${String(tableId)}:`;
  for (const [key, handle] of disconnectTimers.entries()) {
    if (key.startsWith(prefix)) {
      clearTimeout(handle);
      disconnectTimers.delete(key);
    }
  }
}

export function clearAllTableTimers(tableId) {
  clearTurnTimeout(tableId);
  clearSideShowTimeout(tableId);
  clearVariantChoiceTimeout(tableId);
  clearAllDisconnectTimeoutsForTable(tableId);
}