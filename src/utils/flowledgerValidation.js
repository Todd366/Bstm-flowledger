export const isPositiveWholeNumber = value => {
  const number = Number(value);
  return Number.isSafeInteger(number) && number > 0;
};

export const isFutureDate = (value, now = Date.now()) => {
  const timestamp = new Date(value).getTime();
  return Number.isFinite(timestamp) && timestamp > now;
};

export const isAllowedFlowLedgerRole = role =>
  ['storekeeper', 'dispatcher', 'driver', 'receiver', 'manager'].includes(String(role || '').toLowerCase());

export const isAssignedDispatch = (dispatch, user) =>
  Boolean(dispatch && user && dispatch.driverId && dispatch.driverId === user.id);
