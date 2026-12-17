import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, it } from 'node:test';
import {
  describeRemote,
  findPackage,
  findRepoRoot,
  parseHead,
  parseRemoteUrl,
  readGitInfo,
} from '../src/repo.ts';

const base = realpathSync(mkdtempSync(join(tmpdir(), 'localwho-repo-')));
after(() => rmSync(base, { recursive: true, force: true }));

function write(path: string, content: string): void {
  mkdirSync(join(path, '..'), { recursive: true });
  writeFileSync(path, content);
}

describe('git metadata', () => {
  const repo = join(base, 'mono');
  write(join(repo, '.git/HEAD'), 'ref: refs/heads/feature/login\n');
  write(
    join(repo, '.git/config'),
    [
      '[core]',
      '\tbare = false',
      '[remote "upstream"]',
      '\turl = https://github.com/other/fork.git',
      '[remote "origin"]',
      '\turl = https://viuteam@dev.azure.com/viuteam/Project/_git/frontend',
      '\tfetch = +refs/heads/*:refs/remotes/origin/*',
    ].join('\n'),
  );
  write(join(repo, 'package.json'), JSON.stringify({ name: 'mono' }));
  write(
    join(repo, 'apps/web/package.json'),
    JSON.stringify({
      name: '@acme/web',
      dependencies: { next: '15' },
      devDependencies: { vite: '7' },
    }),
  );
  mkdirSync(join(repo, 'apps/web/src'), { recursive: true });

  it('finds the repo root from a nested folder', () => {
    assert.equal(findRepoRoot(join(repo, 'apps/web/src')), repo);
    assert.equal(findRepoRoot('/'), null);
  });

  it('uses the folder name and the origin remote without credentials', () => {
    assert.deepEqual(readGitInfo(repo), {
      name: 'mono',
      branch: 'feature/login',
      remote: 'dev.azure.com/viuteam/Project/_git/frontend',
    });
  });

  it('follows the .git file of a worktree to the common config', () => {
    const worktree = join(base, 'mono-hotfix');
    write(join(repo, '.git/worktrees/mono-hotfix/HEAD'), 'ref: refs/heads/hotfix\n');
    write(join(repo, '.git/worktrees/mono-hotfix/commondir'), '../..\n');
    write(join(worktree, '.git'), `gitdir: ${join(repo, '.git/worktrees/mono-hotfix')}\n`);
    assert.deepEqual(readGitInfo(worktree), {
      name: 'mono-hotfix',
      branch: 'hotfix',
      remote: 'dev.azure.com/viuteam/Project/_git/frontend',
    });
  });

  it('handles a submodule with a relative gitdir and a detached HEAD', () => {
    const submodule = join(repo, 'libs/shared');
    write(join(repo, '.git/modules/shared/HEAD'), 'a1b2c3d4e5f60718293a4b5c6d7e8f9012345678\n');
    write(join(repo, '.git/modules/shared/config'), '[core]\n');
    write(join(submodule, '.git'), 'gitdir: ../../.git/modules/shared\n');
    assert.deepEqual(readGitInfo(submodule), { name: 'shared', branch: 'a1b2c3d', remote: null });
  });

  it('finds the nearest package.json within the repo', () => {
    const pkg = findPackage(join(repo, 'apps/web/src'), repo);
    assert.equal(pkg?.dir, join(repo, 'apps/web'));
    assert.equal(pkg?.name, '@acme/web');
    assert.deepEqual([...(pkg?.dependencies ?? [])], ['next', 'vite']);
  });

  it('does not leave the repo when looking for package.json', () => {
    const empty = join(base, 'outer/repo');
    write(join(base, 'outer/package.json'), JSON.stringify({ name: 'outer' }));
    write(join(empty, '.git/HEAD'), 'ref: refs/heads/main\n');
    assert.equal(findPackage(empty, empty), null);
  });
});

describe('parsers', () => {
  it('parses HEAD', () => {
    assert.equal(parseHead('ref: refs/heads/main\n'), 'main');
    assert.equal(parseHead('ref: refs/remotes/origin/main'), null);
    assert.equal(parseHead('0123456789abcdef0123456789abcdef01234567'), '0123456');
  });

  it('reads the origin url from git config', () => {
    assert.equal(parseRemoteUrl('[remote "origin"]\n  url = "git@x:y/z.git"\n'), 'git@x:y/z.git');
    assert.equal(parseRemoteUrl('[remote "upstream"]\n  url = a\n'), null);
  });

  it('describes remotes of all common hosts', () => {
    assert.equal(
      describeRemote('git@github.com:TorbenVIU/local-who.git'),
      'github.com/TorbenVIU/local-who',
    );
    assert.equal(
      describeRemote('https://user:token@git.ag.ch/web/wap/frontend.git'),
      'git.ag.ch/web/wap/frontend',
    );
    assert.equal(
      describeRemote('git@ssh.dev.azure.com:v3/viuteam/viu.ch/viu.ch'),
      'dev.azure.com/viuteam/viu.ch/viu.ch',
    );
    assert.equal(
      describeRemote('ssh://git@gitlab.example.com:2222/group/app.git/'),
      'gitlab.example.com:2222/group/app',
    );
    assert.equal(describeRemote('not a url'), null);
  });
});
