import {
  resolveBirthdayVerification,
} from './birthday-verification.rules';

import type {
  BirthdaySourceEvidence,
  BirthdayVerificationInput,
} from './birthday-verification.types';

describe('M08 Birthday Verification Rules', () => {
  const input: BirthdayVerificationInput = {
    sourceCustomerId: 'CUSTOMER-001',
    birthdayYear: 2026,
  };

  const evidence: BirthdaySourceEvidence = {
    sourceCustomerId: 'CUSTOMER-001',
    birthdayYear: 2026,
    complete: true,
    reliable: true,
    birthdayUsed: false,
  };

  it('01 returns PENDING without source evidence', () => {
    expect(
      resolveBirthdayVerification(input),
    ).toEqual({
      ...input,
      status: 'PENDING',
    });
  });

  it('02 returns PENDING with null evidence', () => {
    expect(
      resolveBirthdayVerification(input, null),
    ).toEqual({
      ...input,
      status: 'PENDING',
    });
  });

  it('03 rejects evidence belonging to another customer', () => {
    expect(
      resolveBirthdayVerification(input, {
        ...evidence,
        sourceCustomerId: 'CUSTOMER-002',
      }),
    ).toEqual({
      ...input,
      status: 'PENDING',
    });
  });

  it('04 rejects evidence belonging to another birthday cycle', () => {
    expect(
      resolveBirthdayVerification(input, {
        ...evidence,
        birthdayYear: 2025,
      }),
    ).toEqual({
      ...input,
      status: 'PENDING',
    });
  });

  it('05 returns PENDING when evidence is unreliable', () => {
    expect(
      resolveBirthdayVerification(input, {
        ...evidence,
        reliable: false,
      }),
    ).toEqual({
      ...input,
      status: 'PENDING',
    });
  });

  it('06 returns PENDING when reconciliation is incomplete', () => {
    expect(
      resolveBirthdayVerification(input, {
        ...evidence,
        complete: false,
      }),
    ).toEqual({
      ...input,
      status: 'PENDING',
    });
  });

  it('07 returns PENDING when birthday usage is unknown', () => {
    expect(
      resolveBirthdayVerification(input, {
        ...evidence,
        birthdayUsed: null,
      }),
    ).toEqual({
      ...input,
      status: 'PENDING',
    });
  });

  it('08 returns USED for confirmed birthday usage', () => {
    expect(
      resolveBirthdayVerification(input, {
        ...evidence,
        birthdayUsed: true,
      }),
    ).toEqual({
      ...input,
      status: 'USED',
    });
  });

  it('09 preserves confirmed USED with incomplete reconciliation', () => {
    expect(
      resolveBirthdayVerification(input, {
        ...evidence,
        complete: false,
        birthdayUsed: true,
      }),
    ).toEqual({
      ...input,
      status: 'USED',
    });
  });

  it('10 does not accept USED from unreliable evidence', () => {
    expect(
      resolveBirthdayVerification(input, {
        ...evidence,
        reliable: false,
        birthdayUsed: true,
      }),
    ).toEqual({
      ...input,
      status: 'PENDING',
    });
  });

  it('11 returns CLEAR for complete and reliable unused evidence', () => {
    expect(
      resolveBirthdayVerification(input, evidence),
    ).toEqual({
      ...input,
      status: 'CLEAR',
    });
  });

  it('12 rejects an empty source customer identifier', () => {
    const invalidInput = {
      ...input,
      sourceCustomerId: '',
    };

    expect(
      resolveBirthdayVerification(invalidInput, {
        ...evidence,
        sourceCustomerId: '',
      }),
    ).toEqual({
      ...invalidInput,
      status: 'PENDING',
    });
  });

  it('13 rejects a whitespace source customer identifier', () => {
    const invalidInput = {
      ...input,
      sourceCustomerId: '   ',
    };

    expect(
      resolveBirthdayVerification(invalidInput, {
        ...evidence,
        sourceCustomerId: '   ',
      }),
    ).toEqual({
      ...invalidInput,
      status: 'PENDING',
    });
  });

  it.each([
    0,
    -1,
    2026.5,
    Number.NaN,
    Number.POSITIVE_INFINITY,
  ])('14 rejects invalid birthday year: %p', (birthdayYear) => {
    const invalidInput = {
      ...input,
      birthdayYear,
    };

    expect(
      resolveBirthdayVerification(invalidInput, {
        ...evidence,
        birthdayYear,
      }),
    ).toEqual({
      ...invalidInput,
      status: 'PENDING',
    });
  });

  it('15 does not mutate source input or evidence', () => {
    const frozenInput = Object.freeze({
      ...input,
    });

    const frozenEvidence = Object.freeze({
      ...evidence,
    });

    resolveBirthdayVerification(
      frozenInput,
      frozenEvidence,
    );

    expect(frozenInput).toEqual(input);

    expect(frozenEvidence).toEqual(evidence);
  });
});