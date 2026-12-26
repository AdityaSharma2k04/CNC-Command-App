import { resetTestDatabase } from './dbGuard.js';

await resetTestDatabase(process.env.TEST_DATABASE_URL);
console.log('Test database reset cleanly.');
