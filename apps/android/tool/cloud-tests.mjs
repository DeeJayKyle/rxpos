// The sync tests (test/cloud) against today's cloud code, run on this machine (local-cloud.mjs). Never the live cloud.
//   npm ci                                       once, at the root
//   node apps/android/tool/cloud-tests.mjs [test file, default real_cloud, hard_cases, every_record, routes, desk and people]
import process from 'node:process';
import { spawnSync } from 'node:child_process';
import { startCloud, app } from './local-cloud.mjs';

const cloud = await startCloud(process.env.CLOUD_PORT || '8791');
const r = spawnSync('flutter', ['test', '--reporter', 'expanded', '--concurrency', '1', ...(process.argv[2] ? [process.argv[2]] : ['test/cloud/real_cloud_test.dart', 'test/cloud/hard_cases_test.dart', 'test/cloud/every_record_test.dart', 'test/cloud/routes_test.dart', 'test/cloud/desk_test.dart', 'test/cloud/people_test.dart'])], { cwd: app, stdio: 'inherit', env: { ...cloud.env, TZ: 'Africa/Kampala' } });
cloud.stop();
process.exit(r.status ?? 1);
