import type { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db } from '../firebase';
import type {
  AutomationRule,
  HubState,
  Room,
  SmartDevice,
  SmartScene,
} from '../types/smartHome';
import { handleFirestoreError, OperationType } from './firestoreErrors';

const SAFE_DOC_ID = /^[a-zA-Z0-9_-]{1,128}$/;

function toSafeDocId(raw: string): string {
  const sanitized = raw.replace(/:/g, '__').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
  return SAFE_DOC_ID.test(sanitized) ? sanitized : `id_${Date.now().toString(36)}`;
}

function stripUndefined<T extends Record<string, unknown>>(obj: T): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined) {
      out[k] = v;
    }
  }
  return out;
}

function buildDeviceFirestoreFields(uid: string, device: SmartDevice): Record<string, unknown> {
  const safeChannelNames: Record<string, string> | undefined = device.channelNames
    ? Object.fromEntries(
        Object.entries(device.channelNames)
          .slice(0, 16)
          .map(([k, v]) => [String(k).slice(0, 32), String(v).slice(0, 60)])
      )
    : undefined;

  return stripUndefined({
    ownerId: uid,
    id: toSafeDocId(device.id),
    name: (device.name || 'Thiết bị').trim().slice(0, 80),
    roomId: (device.roomId || 'unassigned').trim().slice(0, 64),
    category: device.category,
    tuyaCategory: device.tuyaCategory ? device.tuyaCategory.slice(0, 32) : undefined,
    productName: (device.productName || 'Tuya Smart').trim().slice(0, 80),
    online: Boolean(device.online),
    isOn: Boolean(device.isOn),
    source: device.source,
    brightness: typeof device.brightness === 'number' ? device.brightness : undefined,
    colorTempK: typeof device.colorTempK === 'number' ? device.colorTempK : undefined,
    colorHex: device.colorHex ? device.colorHex.slice(0, 16) : undefined,
    targetTemp: typeof device.targetTemp === 'number' ? device.targetTemp : undefined,
    currentTemp: typeof device.currentTemp === 'number' ? device.currentTemp : undefined,
    humidity: typeof device.humidity === 'number' ? device.humidity : undefined,
    climateMode: device.climateMode,
    fanSpeed: typeof device.fanSpeed === 'number' ? device.fanSpeed : undefined,
    position: typeof device.position === 'number' ? device.position : undefined,
    locked: typeof device.locked === 'boolean' ? device.locked : undefined,
    battery: typeof device.battery === 'number' ? device.battery : undefined,
    powerWatts: typeof device.powerWatts === 'number' ? device.powerWatts : undefined,
    dps: Array.isArray(device.dps) ? device.dps.slice(0, 32) : [],
    channelNames: safeChannelNames && Object.keys(safeChannelNames).length > 0 ? safeChannelNames : undefined,
    updatedAt: (device.updatedAt || new Date().toISOString()).slice(0, 40),
  });
}

export async function ensureUserWorkspace(user: User): Promise<void> {
  const uid = user.uid;
  const userPath = `users/${uid}`;
  const userRef = doc(db, 'users', uid);

  let userExists = false;
  try {
    const snap = await getDoc(userRef);
    userExists = snap.exists();
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, userPath);
  }

  if (!userExists) {
    try {
      await setDoc(userRef, {
        ownerId: uid,
        homeName: 'MTMN SMART',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, userPath);
    }
  }

  const privPath = `users/${uid}/private/info`;
  const privRef = doc(db, 'users', uid, 'private', 'info');
  const email = (user.email || `${uid}@google.local`).slice(0, 160);
  const displayName = user.displayName ? user.displayName.slice(0, 80) : undefined;
  const photoURL = user.photoURL ? user.photoURL.slice(0, 512) : undefined;

  let privData: { email?: string; displayName?: string; photoURL?: string } | null = null;
  try {
    const privSnap = await getDoc(privRef);
    if (privSnap.exists()) {
      privData = privSnap.data() as {
        email?: string;
        displayName?: string;
        photoURL?: string;
      };
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, privPath);
  }

  if (!privData) {
    try {
      await setDoc(
        privRef,
        stripUndefined({
          ownerId: uid,
          email,
          displayName,
          photoURL,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        })
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, privPath);
    }
  } else if (
    privData.email !== email ||
    privData.displayName !== displayName ||
    privData.photoURL !== photoURL
  ) {
    try {
      await updateDoc(
        privRef,
        stripUndefined({
          email,
          displayName,
          photoURL,
          updatedAt: serverTimestamp(),
        })
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, privPath);
    }
  }
}

export async function loadUserSmartHome(uid: string): Promise<{
  state: HubState;
  channelLabels: Record<string, string>;
}> {
  let homeName = 'MTMN SMART';
  let lastSyncedAt: string | undefined;

  const userPath = `users/${uid}`;
  try {
    const userSnap = await getDoc(doc(db, 'users', uid));
    if (userSnap.exists()) {
      const data = userSnap.data() as { homeName?: string; lastSyncedAt?: string };
      if (data.homeName) homeName = data.homeName;
      if (data.lastSyncedAt) lastSyncedAt = data.lastSyncedAt;
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, userPath);
  }

  const rooms: Room[] = [];
  const roomsPath = `users/${uid}/rooms`;
  try {
    const snap = await getDocs(
      query(collection(db, 'users', uid, 'rooms'), where('ownerId', '==', uid), limit(100))
    );
    for (const d of snap.docs) {
      const data = d.data() as Room;
      rooms.push({
        id: data.id || d.id,
        name: data.name,
        floor: data.floor,
        description: data.description,
        imageUrl: data.imageUrl,
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, roomsPath);
  }

  const devices: SmartDevice[] = [];
  const devicesPath = `users/${uid}/devices`;
  try {
    const snap = await getDocs(
      query(collection(db, 'users', uid, 'devices'), where('ownerId', '==', uid), limit(150))
    );
    for (const d of snap.docs) {
      const data = d.data() as SmartDevice;
      devices.push({
        ...data,
        id: data.id || d.id,
        dps: Array.isArray(data.dps) ? data.dps : [],
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, devicesPath);
  }

  const scenes: SmartScene[] = [];
  const scenesPath = `users/${uid}/scenes`;
  try {
    const snap = await getDocs(
      query(collection(db, 'users', uid, 'scenes'), where('ownerId', '==', uid), limit(100))
    );
    for (const d of snap.docs) {
      const data = d.data() as SmartScene;
      scenes.push({
        id: data.id || d.id,
        name: data.name,
        description: data.description,
        icon: data.icon,
        actions: Array.isArray(data.actions) ? data.actions : [],
        lastRunAt: data.lastRunAt,
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, scenesPath);
  }

  const automations: AutomationRule[] = [];
  const autoPath = `users/${uid}/automations`;
  try {
    const snap = await getDocs(
      query(collection(db, 'users', uid, 'automations'), where('ownerId', '==', uid), limit(100))
    );
    for (const d of snap.docs) {
      const raw = d.data() as Omit<AutomationRule, 'triggerType'> & { triggerType?: string };
      const mappedTriggerType: AutomationRule['triggerType'] =
        raw.triggerType === 'schedule'
          ? 'schedule'
          : raw.triggerType === 'power'
          ? 'power'
          : 'sensor';
      automations.push({
        id: raw.id || d.id,
        name: raw.name,
        enabled: Boolean(raw.enabled),
        triggerType: mappedTriggerType,
        time: raw.time,
        days: raw.days,
        conditionText: raw.conditionText,
        actionSummary: raw.actionSummary,
        sceneId: raw.sceneId,
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, autoPath);
  }

  const channelLabels: Record<string, string> = {};
  const labelsPath = `users/${uid}/channelLabels`;
  try {
    const snap = await getDocs(
      query(collection(db, 'users', uid, 'channelLabels'), where('ownerId', '==', uid), limit(200))
    );
    for (const d of snap.docs) {
      const data = d.data() as { channelKey?: string; label?: string };
      if (data.channelKey && data.label) {
        channelLabels[data.channelKey] = data.label;
      }
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, labelsPath);
  }

  return {
    state: {
      homeName,
      rooms,
      devices,
      scenes,
      automations,
      recentCommands: [],
      lastSyncedAt,
    },
    channelLabels,
  };
}

export async function upsertRoomToFirestore(
  uid: string,
  room: Room,
  isNew: boolean
): Promise<void> {
  const roomId = toSafeDocId(room.id);
  const path = `users/${uid}/rooms/${roomId}`;
  const ref = doc(db, 'users', uid, 'rooms', roomId);
  try {
    const payload = stripUndefined({
      name: (room.name || 'Phòng').trim().slice(0, 60),
      floor: (room.floor || 'Tầng 1').trim().slice(0, 32),
      description: (room.description || '').trim().slice(0, 160),
      imageUrl: room.imageUrl ? room.imageUrl.slice(0, 256) : undefined,
      updatedAt: serverTimestamp(),
    });
    if (isNew) {
      await setDoc(ref, {
        ...payload,
        ownerId: uid,
        id: roomId,
        createdAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, payload);
    }
  } catch (err) {
    handleFirestoreError(err, isNew ? OperationType.CREATE : OperationType.UPDATE, path);
  }
}

export async function deleteRoomFromFirestore(
  uid: string,
  roomId: string,
  affectedDevices: SmartDevice[]
): Promise<void> {
  const safeRoomId = toSafeDocId(roomId);
  const path = `users/${uid}/rooms/${safeRoomId}`;
  try {
    const batch = writeBatch(db);
    batch.delete(doc(db, 'users', uid, 'rooms', safeRoomId));
    for (const dev of affectedDevices) {
      const safeDevId = toSafeDocId(dev.id);
      batch.update(doc(db, 'users', uid, 'devices', safeDevId), {
        roomId: (dev.roomId || 'unassigned').slice(0, 64),
        updatedAt: (dev.updatedAt || new Date().toISOString()).slice(0, 40),
        serverUpdatedAt: serverTimestamp(),
      });
    }
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function upsertDeviceToFirestore(
  uid: string,
  device: SmartDevice
): Promise<void> {
  const deviceId = toSafeDocId(device.id);
  const path = `users/${uid}/devices/${deviceId}`;
  const ref = doc(db, 'users', uid, 'devices', deviceId);
  try {
    const existing = await getDoc(ref);
    const fields = buildDeviceFirestoreFields(uid, device);
    if (!existing.exists()) {
      await setDoc(ref, {
        ...fields,
        serverCreatedAt: serverTimestamp(),
        serverUpdatedAt: serverTimestamp(),
      });
    } else {
      const updatePayload = { ...fields };
      delete updatePayload.ownerId;
      delete updatePayload.id;
      await updateDoc(ref, {
        ...updatePayload,
        serverUpdatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function syncDevicesToFirestore(
  uid: string,
  devices: SmartDevice[],
  lastSyncedAt?: string
): Promise<void> {
  const path = `users/${uid}/devices`;
  try {
    const existingSnap = await getDocs(
      query(collection(db, 'users', uid, 'devices'), where('ownerId', '==', uid), limit(150))
    );
    const existingIds = new Set(existingSnap.docs.map((d) => d.id));
    const nextIds = new Set(devices.map((d) => toSafeDocId(d.id)));

    const batch = writeBatch(db);
    for (const dev of devices.slice(0, 150)) {
      const safeId = toSafeDocId(dev.id);
      const ref = doc(db, 'users', uid, 'devices', safeId);
      const fields = buildDeviceFirestoreFields(uid, dev);
      if (existingIds.has(safeId)) {
        const updatePayload = { ...fields };
        delete updatePayload.ownerId;
        delete updatePayload.id;
        batch.update(ref, {
          ...updatePayload,
          serverUpdatedAt: serverTimestamp(),
        });
      } else {
        batch.set(ref, {
          ...fields,
          serverCreatedAt: serverTimestamp(),
          serverUpdatedAt: serverTimestamp(),
        });
      }
    }

    for (const oldId of existingIds) {
      if (!nextIds.has(oldId)) {
        batch.delete(doc(db, 'users', uid, 'devices', oldId));
      }
    }

    if (lastSyncedAt) {
      batch.update(doc(db, 'users', uid), {
        lastSyncedAt: lastSyncedAt.slice(0, 40),
        updatedAt: serverTimestamp(),
      });
    }

    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function deleteDeviceFromFirestore(uid: string, deviceId: string): Promise<void> {
  const safeId = toSafeDocId(deviceId);
  const path = `users/${uid}/devices/${safeId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'devices', safeId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function upsertSceneToFirestore(
  uid: string,
  scene: SmartScene,
  isNew: boolean
): Promise<void> {
  const safeId = toSafeDocId(scene.id);
  const path = `users/${uid}/scenes/${safeId}`;
  const ref = doc(db, 'users', uid, 'scenes', safeId);
  try {
    const payload = stripUndefined({
      name: (scene.name || 'Kịch bản').trim().slice(0, 80),
      description: (scene.description || '').trim().slice(0, 160),
      icon: (scene.icon || 'sun').slice(0, 24),
      actions: Array.isArray(scene.actions) ? scene.actions.slice(0, 20) : [],
      lastRunAt: scene.lastRunAt ? scene.lastRunAt.slice(0, 40) : undefined,
      updatedAt: serverTimestamp(),
    });
    if (isNew) {
      await setDoc(ref, {
        ...payload,
        ownerId: uid,
        id: safeId,
        createdAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, payload);
    }
  } catch (err) {
    handleFirestoreError(err, isNew ? OperationType.CREATE : OperationType.UPDATE, path);
  }
}

export async function deleteSceneFromFirestore(uid: string, sceneId: string): Promise<void> {
  const safeId = toSafeDocId(sceneId);
  const path = `users/${uid}/scenes/${safeId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'scenes', safeId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function upsertAutomationToFirestore(
  uid: string,
  auto: AutomationRule,
  isNew: boolean
): Promise<void> {
  const safeId = toSafeDocId(auto.id);
  const path = `users/${uid}/automations/${safeId}`;
  const ref = doc(db, 'users', uid, 'automations', safeId);
  try {
    const payload = stripUndefined({
      name: (auto.name || 'Lịch hẹn').trim().slice(0, 80),
      enabled: Boolean(auto.enabled),
      triggerType: auto.triggerType === 'schedule' ? 'schedule' : 'state',
      time: auto.time ? auto.time.slice(0, 12) : undefined,
      days: Array.isArray(auto.days) ? auto.days.slice(0, 7) : undefined,
      conditionText: (auto.conditionText || '').slice(0, 120),
      actionSummary: (auto.actionSummary || '').slice(0, 120),
      sceneId: auto.sceneId ? auto.sceneId.slice(0, 64) : undefined,
      updatedAt: serverTimestamp(),
    });
    if (isNew) {
      await setDoc(ref, {
        ...payload,
        ownerId: uid,
        id: safeId,
        createdAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, payload);
    }
  } catch (err) {
    handleFirestoreError(err, isNew ? OperationType.CREATE : OperationType.UPDATE, path);
  }
}

export async function deleteAutomationFromFirestore(
  uid: string,
  automationId: string
): Promise<void> {
  const safeId = toSafeDocId(automationId);
  const path = `users/${uid}/automations/${safeId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'automations', safeId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function saveChannelLabelToFirestore(
  uid: string,
  channelKey: string,
  label: string
): Promise<void> {
  const labelId = toSafeDocId(channelKey);
  const path = `users/${uid}/channelLabels/${labelId}`;
  const ref = doc(db, 'users', uid, 'channelLabels', labelId);
  try {
    const snap = await getDoc(ref);
    const trimmed = label.trim().slice(0, 60);
    if (!snap.exists()) {
      await setDoc(ref, {
        ownerId: uid,
        channelKey: channelKey.slice(0, 128),
        label: trimmed,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        label: trimmed,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function clearUserWorkspaceInFirestore(uid: string): Promise<void> {
  const subcollections = ['rooms', 'devices', 'scenes', 'automations', 'channelLabels'] as const;
  try {
    const batch = writeBatch(db);
    for (const sub of subcollections) {
      const snap = await getDocs(
        query(collection(db, 'users', uid, sub), where('ownerId', '==', uid), limit(150))
      );
      for (const d of snap.docs) {
        batch.delete(d.ref);
      }
    }
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `users/${uid}`);
  }
}
