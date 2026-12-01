import React, { createContext, useContext } from 'react';
import { Capacitor } from '@capacitor/core';
import type { Church } from '../types';
import { useSignalWireVoice } from '../hooks/useSignalWireVoice';
import { VoiceSoftphone } from '../components/VoiceSoftphone';
import { DEFAULT_API_BASE } from '../services/apiClient';

export type VoiceContextValue = ReturnType<typeof useSignalWireVoice> & {
    voiceAddonEnabled: boolean;
};

const NOOP_ASYNC = async () => {};
const FALLBACK_VOICE: VoiceContextValue = {
    status: 'disabled',
    error: null,
    activeCall: null,
    incomingCall: null,
    isSpeakerOn: false,
    dial: async () => {
        throw new Error('Voice softphone is not available.');
    },
    answer: NOOP_ASYNC,
    reject: NOOP_ASYNC,
    hangup: NOOP_ASYNC,
    toggleMute: NOOP_ASYNC,
    toggleSpeaker: NOOP_ASYNC,
    sendDtmf: NOOP_ASYNC,
    voiceAddonEnabled: false,
};

const VoiceContext = createContext<VoiceContextValue>(FALLBACK_VOICE);

export const VoiceProvider: React.FC<{
    church: Church | null;
    enabled: boolean;
    children: React.ReactNode;
}> = ({ church, enabled, children }) => {
    const voiceAddonEnabled = Boolean(enabled && church?.voiceAddOn?.enabled);
    const apiBaseUrl = Capacitor.isNativePlatform() ? DEFAULT_API_BASE : '';
    const voice = useSignalWireVoice({
        churchId: church?.id || '',
        voiceAddonEnabled,
        apiBaseUrl,
    });

    return (
        <VoiceContext.Provider value={{ ...voice, voiceAddonEnabled }}>
            {children}
            {voiceAddonEnabled && (
                <VoiceSoftphone
                    activeCall={voice.activeCall}
                    incomingCall={voice.incomingCall}
                    isSpeakerOn={voice.isSpeakerOn}
                    onAnswer={voice.answer}
                    onReject={voice.reject}
                    onHangup={voice.hangup}
                    onToggleMute={voice.toggleMute}
                    onToggleSpeaker={voice.toggleSpeaker}
                    onSendDtmf={voice.sendDtmf}
                />
            )}
        </VoiceContext.Provider>
    );
};

export function useVoice(): VoiceContextValue {
    return useContext(VoiceContext);
}
