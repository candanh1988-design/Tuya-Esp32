import fs from 'node:fs';
import path from 'node:path';
import type { HubState } from '../src/types/smartHome.ts';

const DATA_DIR = path.resolve(process.cwd(), 'data');
const USERS_DIR = path.resolve(DATA_DIR, 'users');
const SAFE_UID_REGEX = /^[a-zA-Z0-9_-]{1,128}$/;

function assertConfinedPath(targetPath: string, baseDir: string) {
  const resolvedBase = path.resolve(baseDir);
  const resolvedTarget = path.resolve(targetPath);
  if (!resolvedTarget.startsWith(resolvedBase + path.sep)) {
    throw new Error('Đường dẫn lưu trữ không hợp lệ.');
  }
}

function getUserStorePath(userUid: string): string {
  if (!SAFE_UID_REGEX.test(userUid)) {
    throw new Error('Mã người dùng không hợp lệ.');
  }
  const target = path.resolve(USERS_DIR, `${userUid}.json`);
  assertConfinedPath(target, USERS_DIR);
  return target;
}

export function createInitialHubState(): HubState {
  return {
    homeName: 'MTMN SMART',
    rooms: [],
    devices: [],
    scenes: [],
    automations: [],
    recentCommands: [],
  };
}

export function loadHubState(userUid: string): HubState {
  try {
    const storePath = getUserStorePath(userUid);
    if (!fs.existsSync(storePath)) {
      const initial = createInitialHubState();
      saveHubState(userUid, initial);
      return initial;
    }
    const raw = fs.readFileSync(storePath, 'utf8');
    const parsed = JSON.parse(raw) as HubState;
    if (!parsed || !Array.isArray(parsed.rooms) || !Array.isArray(parsed.devices)) {
      throw new Error('Dữ liệu lưu trữ không hợp lệ.');
    }
    return parsed;
  } catch {
    const initial = createInitialHubState();
    saveHubState(userUid, initial);
    return initial;
  }
}

export function saveHubState(userUid: string, state: HubState): void {
  const storePath = getUserStorePath(userUid);
  if (!fs.existsSync(USERS_DIR)) {
    fs.mkdirSync(USERS_DIR, { recursive: true });
  }
  const tmpPath = path.resolve(USERS_DIR, `${userUid}.${process.pid}.tmp`);
  assertConfinedPath(tmpPath, USERS_DIR);
  fs.writeFileSync(tmpPath, JSON.stringify(state, null, 2), 'utf8');
  fs.renameSync(tmpPath, storePath);
}
