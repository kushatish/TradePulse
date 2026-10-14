const { test } = require('node:test');
const assert = require('node:assert/strict');
const axios = require('axios');
const verify = require('../services/panVerification');

test('PAN adapter sends credentials, authorization and bounded timeouts', async (context) => {
  const original = { id: process.env.DEEPVUE_CLIENTID, secret: process.env.DEEPVUE_SECRET_KEY };
  process.env.DEEPVUE_CLIENTID = 'synthetic-client';
  process.env.DEEPVUE_SECRET_KEY = 'synthetic-secret';
  const expected = { data: { pan_number: 'ABCDE1234F', full_name: 'Synthetic User' } };
  context.mock.method(axios, 'post', async (url, form, options) => {
    assert.equal(url, 'https://production.deepvue.tech/v1/authorize');
    assert.equal(form.get('client_id'), 'synthetic-client');
    assert.equal(form.get('client_secret'), 'synthetic-secret');
    assert.equal(options.timeout, 8000);
    return { data: { access_token: 'synthetic-token' } };
  });
  context.mock.method(axios, 'get', async (url, options) => {
    assert.equal(
      url,
      'https://production.deepvue.tech/v1/verification/pan-plus?pan_number=ABCDE1234F',
    );
    assert.equal(options.headers.Authorization, 'Bearer synthetic-token');
    assert.equal(options.headers['x-api-key'], 'synthetic-secret');
    assert.equal(options.timeout, 8000);
    return { data: expected };
  });
  try {
    assert.deepEqual(await verify('ABCDE1234F'), expected);
  } finally {
    for (const [key, value] of [
      ['DEEPVUE_CLIENTID', original.id],
      ['DEEPVUE_SECRET_KEY', original.secret],
    ]) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});

test('PAN authentication failure stops lookup and hides provider error details', async (context) => {
  context.mock.method(axios, 'post', async () => {
    throw new Error('private provider response');
  });
  const lookup = context.mock.method(axios, 'get', async () => {
    throw new Error('must not be reached');
  });
  await assert.rejects(
    verify('ABCDE1234F'),
    (err) => err.isOperational && !err.message.includes('private provider response'),
  );
  assert.equal(lookup.mock.callCount(), 0);
});

test('PAN lookup timeout returns a safe operational error', async (context) => {
  context.mock.method(axios, 'post', async () => ({ data: { access_token: 'synthetic-token' } }));
  context.mock.method(axios, 'get', async () => {
    const err = new Error('timeout: private transport data');
    err.code = 'ECONNABORTED';
    throw err;
  });
  await assert.rejects(
    verify('ABCDE1234F'),
    (err) => err.isOperational && err.message === 'Failed to verify PAN number',
  );
});
