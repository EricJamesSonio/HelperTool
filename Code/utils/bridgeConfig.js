'use strict';

const HELPER_PORT = Number(process.env.HELPER_BRIDGE_PORT) || 4710;
const RESEARCHER_URL = 'http://127.0.0.1:4711';

module.exports = { HELPER_PORT, RESEARCHER_URL };
