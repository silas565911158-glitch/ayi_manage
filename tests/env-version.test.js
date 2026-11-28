'use strict';

const { MemoryRepository, emptyDatabase } = require('../shared/memory-repository');
const { handleAction } = require('../shared/backend-core');
const { createHandler } = require('../cloudfunctions/attendance/index');

describe('environment version isolation', () => {
  test('stores the repository environment on new contracts', async () => {
    const repository = new MemoryRepository(emptyDatabase(), { envVersion: 'trial' });
    repository.insertUser({ openid: 'employer', role: 'employer', activeContractId: null });

    const created = await handleAction({
      action: 'createContract',
      payload: validContract(),
      openid: 'employer',
      now: new Date('2026-11-11T01:00:00.000Z'),
      repository
    });

    expect(repository.contracts[0].envVersion).toBe('trial');
    expect(created.contract).not.toHaveProperty('envVersion');
  });

  test('release queries include release and legacy contracts but exclude trial contracts', () => {
    const repository = new MemoryRepository(emptyDatabase(), { envVersion: 'release' });
    repository.insertUser({ openid: 'employer', role: 'employer', activeContractId: null });
    repository.contracts.push(
      contract({ _id: 'release-contract', envVersion: 'release', status: 'active', inviteCode: 'RELEASE00' }),
      contract({ _id: 'legacy-contract', status: 'ended', inviteCode: 'LEGACY000' }),
      contract({ _id: 'trial-contract', envVersion: 'trial', status: 'active', inviteCode: 'TRIAL000' })
    );

    const visible = repository.listContractsForParticipant('employer');
    expect(visible.map((contract) => contract._id)).toEqual(
      expect.arrayContaining(['release-contract', 'legacy-contract'])
    );
    expect(visible.map((contract) => contract._id)).not.toContain('trial-contract');
    expect(repository.findActiveContractByParticipant('employer')).toMatchObject({
      _id: 'release-contract'
    });
    expect(repository.findContractByInviteCode('TRIAL000')).toBeNull();
  });

  test('cloud functions pass WeChat environment version to the repository factory', async () => {
    const repository = new MemoryRepository(emptyDatabase(), { envVersion: 'trial' });
    const cloudSDK = {
      init: () => {},
      getWXContext: () => ({ OPENID: 'openid-server', ENV_VERSION: 'trial' }),
      database: () => repository
    };
    const repositoryFactory = jest.fn((sdk, envVersion) => {
      expect(envVersion).toBe('trial');
      return new MemoryRepository(emptyDatabase(), { envVersion });
    });

    const handler = createHandler({
      cloudSDK,
      repositoryFactory,
      now: () => new Date('2026-11-11T01:00:00.000Z')
    });

    await handler({ action: 'bootstrapUser', payload: { role: 'employer' } });
    expect(repositoryFactory).toHaveBeenCalledWith(cloudSDK, 'trial');
  });
});

function validContract() {
  return {
    totalAmount: 8000,
    targetDays: 26,
    startDate: '2026-11-11',
    address: '上海市黄浦区',
    latitude: 31.2304,
    longitude: 121.4737,
    radiusMeters: 300
  };
}

function contract(overrides = {}) {
  return {
    _id: 'contract',
    employerOpenid: 'employer',
    employeeOpenid: null,
    totalAmount: 8000,
    targetDays: 26,
    startDate: '2026-11-11',
    status: 'active',
    homeLocation: { latitude: 31.2304, longitude: 121.4737, address: 'home' },
    radiusMeters: 300,
    inviteCode: 'TRIAL000',
    inviteExpiresAt: '2026-11-12T01:00:00.000Z',
    createdAt: '2026-11-11T01:00:00.000Z',
    ...overrides
  };
}
