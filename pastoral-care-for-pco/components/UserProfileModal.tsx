
import React, { useState } from 'react';
import { auth } from '../services/firebase';
import { verifyBeforeUpdateEmail, updatePassword, reauthenticateWithCredential, EmailAuthProvider, updateProfile } from 'firebase/auth';
import { firestore } from '../services/firestoreService';
import { User, Church } from '../types';
import { CallingPreferencesPanel } from './CallingPreferencesPanel';

interface UserProfileModalProps {
  user: User;
  church: Church;
  onClose: () => void;
  onUpdate: () => void;
}

const UserProfileModal: React.FC<UserProfileModalProps> = ({ user, church, onClose, onUpdate }) => {
  const [activeTab, setActiveTab] = useState<'profile' | 'calling'>('profile');
  const [name, setName] = useState(user.name);
  const [email, setEmail] = useState(user.email);
  const [newPassword, setNewPassword] = useState('');
  const [currentPassword, setCurrentPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);

    try {
      const currentUser = auth.currentUser;
      if (!currentUser) throw new Error("No authenticated user session.");

      const cleanEmail = email.trim();
      const isEmailChanged = cleanEmail.toLowerCase() !== user.email.toLowerCase();
      const isPasswordChanged = newPassword.length > 0;

      // If sensitive changes, require re-auth
      if (isEmailChanged || isPasswordChanged) {
        if (!currentPassword) {
          throw new Error("Current password is required to change email or password.");
        }
        const credential = EmailAuthProvider.credential(currentUser.email!, currentPassword);
        await reauthenticateWithCredential(currentUser, credential);
      }

      const updates: Promise<any>[] = [];

      // 1. Auth Updates
      if (isEmailChanged) {
        updates.push(verifyBeforeUpdateEmail(currentUser, cleanEmail));
      }
      if (isPasswordChanged) {
        updates.push(updatePassword(currentUser, newPassword));
      }
      if (name !== user.name) {
        updates.push(updateProfile(currentUser, { displayName: name }));
      }

      await Promise.all(updates);

      // 2. Firestore Update
      // If email changed, we do not update it in Firestore yet because the new email is not verified
      // and request.auth.token.email still holds the old email, causing Firestore rules to reject it.
      // Firestore email will sync on next app load once user completes the verification link.
      if (name !== user.name) {
        await firestore.createUserProfile({ 
            ...user, 
            name 
        });
      }

      onUpdate();
      onClose();
      if (isEmailChanged) {
        alert(`Profile updated. A verification link has been sent to ${cleanEmail}. Please click the link to verify and complete the email change.`);
      } else {
        alert("Profile updated successfully.");
      }

    } catch (err: any) {
      console.error(err);
      if (err.code === 'auth/wrong-password') {
        setError("Incorrect current password.");
      } else if (err.code === 'auth/email-already-in-use') {
        setError("This email is already in use.");
      } else if (err.code === 'auth/weak-password') {
        setError("Password should be at least 6 characters.");
      } else if (err.code === 'auth/requires-recent-login') {
         setError("Please sign out and sign in again to perform this action.");
      } else {
        setError(err.message || "Failed to update profile.");
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm animate-in fade-in duration-200">
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Account Settings"
        className={`bg-white dark:bg-slate-900 text-slate-900 dark:text-white rounded-3xl w-full ${activeTab === 'calling' ? 'max-w-2xl' : 'max-w-md'} max-h-[90dvh] overflow-y-auto p-6 sm:p-8 shadow-2xl border border-slate-200 dark:border-slate-800 relative transition-all`}
      >
        <button 
            type="button"
            onClick={onClose}
            aria-label="Close account settings"
            className="absolute top-6 right-6 p-1.5 rounded-full text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
        >
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>
        </button>

        <div className="mb-5">
            <h2 className="text-2xl font-bold text-slate-900 dark:text-white tracking-tight">Account Settings</h2>
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400 mt-1">{church.name}</p>
        </div>

        <div className="flex gap-2 mb-6 p-1 bg-slate-100 dark:bg-slate-800 rounded-xl">
            <button
                type="button"
                onClick={() => setActiveTab('profile')}
                className={`flex-1 py-2 rounded-lg text-xs font-bold transition ${activeTab === 'profile' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}
            >
                Profile
            </button>
            <button
                type="button"
                onClick={() => setActiveTab('calling')}
                className={`flex-1 py-2 rounded-lg text-xs font-bold transition ${activeTab === 'calling' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}
            >
                Calling Hours &amp; Voicemail
            </button>
        </div>

        {activeTab === 'calling' ? (
            <CallingPreferencesPanel
                user={user}
                churchId={church.id}
                churchTimezone={church.timezone || 'America/Chicago'}
                onSaved={() => onUpdate()}
            />
        ) : (
        <>
        {error && (
            <div className="mb-6 p-4 bg-rose-50 border border-rose-100 rounded-xl text-rose-600 text-xs font-bold flex items-start gap-2">
                <span>⚠️</span>
                <span>{error}</span>
            </div>
        )}

        <form onSubmit={handleSave} className="space-y-5">
            <div>
                <label className="block text-[10px] font-bold uppercase text-slate-400 tracking-wide mb-2">Full Name</label>
                <input 
                    type="text" 
                    value={name} 
                    onChange={e => setName(e.target.value)} 
                    className="w-full bg-white border border-slate-200 rounded-xl px-4 py-3 font-bold text-slate-900 outline-none focus:ring-2 focus:ring-indigo-500 transition-all"
                    required
                />
            </div>

            <div>
                <label className="block text-[10px] font-bold uppercase text-slate-400 tracking-wide mb-2">Email Address</label>
                <input 
                    type="email" 
                    value={email} 
                    onChange={e => setEmail(e.target.value)} 
                    className="w-full bg-white border border-slate-200 rounded-xl px-4 py-3 font-bold text-slate-900 outline-none focus:ring-2 focus:ring-indigo-500 transition-all"
                    required
                />
            </div>

            <div>
                <label className="block text-[10px] font-bold uppercase text-slate-400 tracking-wide mb-2">New Password (Optional)</label>
                <input 
                    type="password" 
                    autoComplete="new-password"
                    value={newPassword} 
                    onChange={e => setNewPassword(e.target.value)} 
                    placeholder="Leave blank to keep current"
                    className="w-full bg-white border border-slate-200 rounded-xl px-4 py-3 font-bold text-slate-900 outline-none focus:ring-2 focus:ring-indigo-500 transition-all placeholder:text-slate-300"
                />
            </div>

            {(email.toLowerCase().trim() !== user.email.toLowerCase().trim() || newPassword.length > 0) && (
                <div className="pt-4 border-t border-slate-100 animate-in fade-in slide-in-from-top-2">
                    <label className="block text-[10px] font-bold uppercase text-slate-500 tracking-wide mb-2">Current Password (Required)</label>
                    <input 
                        type="password" 
                        autoComplete="current-password"
                        value={currentPassword} 
                        onChange={e => setCurrentPassword(e.target.value)} 
                        className="w-full bg-white border border-slate-300 rounded-xl px-4 py-3 font-bold text-slate-900 outline-none focus:ring-2 focus:ring-indigo-500 transition-all"
                        required
                    />
                </div>
            )}

            <button type="submit" disabled={loading} className="w-full bg-indigo-600 text-white font-bold text-xs uppercase tracking-wide py-4 rounded-xl hover:bg-indigo-700 transition-all shadow-lg shadow-indigo-200 mt-4 disabled:opacity-50">
                {loading ? 'Saving...' : 'Save Changes'}
            </button>
        </form>
        </>
        )}
      </div>
    </div>
  );
};

export default UserProfileModal;
