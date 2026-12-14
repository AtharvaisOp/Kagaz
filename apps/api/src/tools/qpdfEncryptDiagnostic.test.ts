import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PDFDocument } from 'pdf-lib';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  DEFAULT_NATIVE_POLICY,
  runNative,
  type NativeRequest,
} from './nativeRunner.js';
import { encryptionJob, protectPdf } from './security.js';
import { createTempWorkspace } from './workspace.js';

/**
 * Diagnoses qpdf encryption under the same process limits and environment the
 * native runner applies. CI (Ubuntu 26.04, qpdf 12.3.2) fails to encrypt
 * through the runner while a direct invocation succeeds; this test reports
 * which limit or setting makes the difference. Passwords are fixed dummies.
 */
const qpdf = process.env.QPDF_PATH ?? 'qpdf';
const limits = DEFAULT_NATIVE_POLICY.limits;
let directory: string;

beforeAll(async () => {
  directory = await mkdtemp(join(tmpdir(), 'kagaz-qpdf-diagnostic-'));
  const doc = await PDFDocument.create();
  doc.addPage().drawText('diagnostic');
  await writeFile(join(directory, 'input.pdf'), await doc.save());
});
afterAll(async () => {
  await rm(directory, { recursive: true, force: true });
});

function run(
  name: string,
  prlimit: readonly string[] | null,
  env: NodeJS.ProcessEnv,
) {
  const output = join(directory, `${name}.pdf`);
  const qpdfArgs = [
    join(directory, 'input.pdf'),
    '--encrypt',
    '--user-password=diag-user',
    '--owner-password=diag-owner',
    '--bits=256',
    '--',
    output,
  ];
  const result = prlimit
    ? spawnSync('/usr/bin/prlimit', [...prlimit, '--', qpdf, ...qpdfArgs], {
        cwd: directory,
        env,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
      })
    : spawnSync(qpdf, qpdfArgs, {
        cwd: directory,
        env,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
      });
  return {
    name,
    status: result.status,
    signal: result.signal,
    error: result.error?.message ?? null,
    stderr: (result.stderr ?? '').slice(0, 2000),
    output: existsSync(output),
  };
}

describe.runIf(process.platform === 'linux')(
  'qpdf encryption under native-runner limits',
  () => {
    it('reports which runner condition blocks encryption', async () => {
      const runnerEnv = {
        PATH: process.env.PATH,
        TEMP: directory,
        TMP: directory,
        TMPDIR: directory,
        HOME: directory,
        LANG: 'C',
        OMP_THREAD_LIMIT: '1',
        OPENBLAS_NUM_THREADS: '1',
        PYTHONDONTWRITEBYTECODE: '1',
      };
      const as = `--as=${limits.addressSpace}`;
      const cpu = `--cpu=${limits.cpuSeconds}`;
      const fsize = `--fsize=${limits.fileBytes}`;
      const info = spawnSync(qpdf, ['--version'], { encoding: 'utf8' });
      const crypto = spawnSync(qpdf, ['--show-crypto'], { encoding: 'utf8' });
      const results = [
        run('direct-inherited-env', null, process.env),
        run('direct-runner-env', null, runnerEnv),
        run('prlimit-all-runner-env', [as, cpu, fsize], runnerEnv),
        run('prlimit-all-inherited-env', [as, cpu, fsize], process.env),
        run('prlimit-no-as', [cpu, fsize], runnerEnv),
        run('prlimit-no-cpu', [as, fsize], runnerEnv),
        run('prlimit-no-fsize', [as, cpu], runnerEnv),
        run('prlimit-as-1g', [`--as=${1024 ** 3}`, cpu, fsize], runnerEnv),
        run('prlimit-as-4g', [`--as=${4 * 1024 ** 3}`, cpu, fsize], runnerEnv),
      ];
      // The production path: a qpdf job file through the real native runner.
      const jobOutput = join(directory, 'job-file-runner.pdf');
      const jobFile = join(directory, 'job.json');
      await writeFile(
        jobFile,
        encryptionJob(
          join(directory, 'input.pdf'),
          jobOutput,
          'diag-user',
          'diag-owner',
          { print: true, copy: true, modify: true, annotate: true },
        ),
        { mode: 0o600 },
      );
      const job = await runNative({
        executable: qpdf,
        args: [`--job-json-file=${jobFile}`],
        cwd: directory,
        signal: new AbortController().signal,
      }).then(
        (result) => ({
          status: result.exitCode,
          stderr: result.stderr.slice(0, 2000),
        }),
        (error: unknown) => ({
          status: null,
          stderr: error instanceof Error ? error.message : 'unknown',
        }),
      );
      results.push({
        name: 'job-file-native-runner',
        status: job.status,
        signal: null,
        error: null,
        stderr: job.stderr,
        output: existsSync(jobOutput),
      });
      // Written to the raw stream so CI logs show it whether or not it passes.
      process.stderr.write(
        `QPDF-DIAGNOSTIC ${JSON.stringify({
          version: info.stdout.split('\n')[0],
          crypto: crypto.stdout.trim(),
          limits,
          results,
        })}\n`,
      );
      // The production runner applies all limits with its own environment.
      expect(
        results.find((r) => r.name === 'prlimit-all-runner-env'),
      ).toMatchObject({
        status: 0,
        output: true,
      });
    });

    it('records every qpdf call protectPdf makes', async () => {
      const workspace = await createTempWorkspace(directory);
      const doc = await PDFDocument.create();
      doc.addPage().drawText('diagnostic');
      await writeFile(workspace.input, await doc.save());
      const calls: unknown[] = [];
      const runner = async (request: NativeRequest) => {
        const secretFiles = (await readdir(request.cwd)).filter((name) =>
          name.startsWith('secret-'),
        ).length;
        const args = request.args.map((arg) => arg.replace(directory, '<dir>'));
        try {
          const result = await runNative(request);
          calls.push({
            args,
            secretFiles,
            exitCode: result.exitCode,
            stdout: result.stdout.slice(0, 300),
            stderr: result.stderr.slice(0, 2000),
          });
          return result;
        } catch (error) {
          calls.push({
            args,
            secretFiles,
            rejected: error instanceof Error ? error.message : 'unknown',
          });
          throw error;
        }
      };
      const outcome = await protectPdf(
        workspace.input,
        workspace.output,
        {
          userPassword: 'diag-user',
          ownerPassword: null,
          permissions: {
            print: true,
            copy: true,
            modify: true,
            annotate: true,
          },
        },
        new AbortController().signal,
        { qpdf, runner },
      ).then(
        () => 'ok',
        (error: unknown) =>
          error instanceof Error
            ? `${error.name}: ${error.message}`
            : 'unknown',
      );
      process.stderr.write(
        `QPDF-PROTECT-DIAGNOSTIC ${JSON.stringify({ outcome, calls })}\n`,
      );
      await workspace.cleanup();
      expect(outcome).toBe('ok');
    });
  },
);
