import { isPositiveWholeNumber, isFutureDate, isAllowedFlowLedgerRole, isAssignedDispatch } from './flowledgerValidation';

describe('FlowLedger validation', () => {
  test('accepts only positive safe whole quantities', () => {
    expect(isPositiveWholeNumber('1')).toBe(true);
    expect(isPositiveWholeNumber('0')).toBe(false);
    expect(isPositiveWholeNumber('-2')).toBe(false);
    expect(isPositiveWholeNumber('1.5')).toBe(false);
    expect(isPositiveWholeNumber('not-a-number')).toBe(false);
  });

  test('rejects past and invalid delivery dates', () => {
    expect(isFutureDate('2030-01-01T00:00:00Z', Date.parse('2029-01-01T00:00:00Z'))).toBe(true);
    expect(isFutureDate('2020-01-01T00:00:00Z', Date.parse('2029-01-01T00:00:00Z'))).toBe(false);
    expect(isFutureDate('invalid', 0)).toBe(false);
  });

  test('allows only the five provisioned roles', () => {
    ['storekeeper','dispatcher','driver','receiver','manager'].forEach(role => expect(isAllowedFlowLedgerRole(role)).toBe(true));
    expect(isAllowedFlowLedgerRole('admin')).toBe(false);
    expect(isAllowedFlowLedgerRole('')).toBe(false);
  });

  test('matches dispatch assignment to the authenticated driver', () => {
    expect(isAssignedDispatch({ driverId: 'user-1' }, { id: 'user-1' })).toBe(true);
    expect(isAssignedDispatch({ driverId: 'user-1' }, { id: 'user-2' })).toBe(false);
    expect(isAssignedDispatch({ driverId: null }, { id: 'user-1' })).toBe(false);
  });
});
