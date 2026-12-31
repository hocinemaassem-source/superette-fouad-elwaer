import { createContext, useContext, useEffect, useState, useCallback } from 'react';
import { isFirebaseConfigured } from '../firebase/config';
import {
  activateDeviceWithCode,
  clearSavedActivationCode,
  getPersistentDeviceId,
  getSavedActivationCode,
  subscribeToActivationStatus,
} from '../services/deviceLock';

const ActivationContext = createContext({
  isActivated: false,
  checkingActivation: true,
  activationCode: '',
  activationLabel: '',
  deviceId: '',
  revocationError: '',
  activateWithCode: async () => {},
});

export function ActivationProvider({ children, onRevokedCallback = null }) {
  const [deviceId, setDeviceId] = useState('');
  const [activationCode, setActivationCode] = useState('');
  const [activationLabel, setActivationLabel] = useState('');
  const [isActivated, setIsActivated] = useState(false);
  const [checkingActivation, setCheckingActivation] = useState(true);
  const [revocationError, setRevocationError] = useState('');

  // Hydrate persistent device ID and locally saved activation code on startup
  useEffect(() => {
    let active = true;
    async function init() {
      const [id, savedCode] = await Promise.all([
        getPersistentDeviceId(),
        getSavedActivationCode(),
      ]);
      if (!active) return;
      setDeviceId(id);
      if (savedCode) {
        setActivationCode(savedCode);
        if (!isFirebaseConfigured) {
          setIsActivated(false);
          setCheckingActivation(false);
        }
      } else {
        setIsActivated(false);
        setCheckingActivation(false);
      }
    }
    init();
    return () => {
      active = false;
    };
  }, []);

  // Real-time Firestore listener for remote revocation
  useEffect(() => {
    if (!activationCode || !deviceId || !isFirebaseConfigured) {
      return undefined;
    }

    const unsubscribe = subscribeToActivationStatus({
      code: activationCode,
      deviceId,
      onValid: (info) => {
        setActivationLabel(info.label || '');
        setIsActivated(true);
        setRevocationError('');
        setCheckingActivation(false);
      },
      onRevoked: async (message) => {
        await clearSavedActivationCode();
        setActivationCode('');
        setActivationLabel('');
        setIsActivated(false);
        setRevocationError(message);
        setCheckingActivation(false);
        if (typeof onRevokedCallback === 'function') {
          await onRevokedCallback();
        }
      },
    });

    return () => unsubscribe();
  }, [activationCode, deviceId, onRevokedCallback]);

  const activateWithCode = useCallback(
    async (rawCode) => {
      setRevocationError('');
      const currentId = deviceId || (await getPersistentDeviceId());
      const res = await activateDeviceWithCode(rawCode, { deviceIdOverride: currentId });
      setDeviceId(res.deviceId);
      setActivationCode(res.code);
      setActivationLabel(res.label || '');
      setIsActivated(true);
      setCheckingActivation(false);
      return res;
    },
    [deviceId]
  );

  return (
    <ActivationContext.Provider
      value={{
        isActivated,
        checkingActivation,
        activationCode,
        activationLabel,
        deviceId,
        revocationError,
        activateWithCode,
      }}
    >
      {children}
    </ActivationContext.Provider>
  );
}

export function useActivation() {
  return useContext(ActivationContext);
}
