// Keeps test projects out of the developer's real approval list.
import os from 'node:os';
import path from 'node:path';

process.env.KERNOVA_TRUST_FILE = path.join(os.tmpdir(), `kernova-test-trust-${process.pid}.json`);
