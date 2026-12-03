import React from 'react';
import { X } from 'lucide-react';

export const Toast: React.FC<{ msg: string; type: 'success' | 'error'; onClose: () => void }> = ({ msg, type, onClose }) => (
    <div
        role={type === 'error' ? 'alert' : 'status'}
        aria-live={type === 'error' ? 'assertive' : 'polite'}
        className={`fixed top-5 left-1/2 -translate-x-1/2 z-[200] flex items-center gap-3 px-5 py-3 rounded-2xl shadow-2xl text-sm font-semibold text-white transition-all ${type === 'success' ? 'bg-emerald-600' : 'bg-red-600'}`}
    >
        <span>{msg}</span>
        <button type="button" onClick={onClose} title="Close notification" aria-label="Close notification" className="ml-1 p-1 opacity-80 hover:opacity-100 rounded-full">
            <X size={14} aria-hidden="true" />
        </button>
    </div>
);
