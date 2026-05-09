/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useMemo, useRef } from 'react';
import { 
  collection, 
  addDoc, 
  query, 
  where,
  getDoc,
  onSnapshot, 
  updateDoc, 
  doc, 
  setDoc,
  writeBatch,
  serverTimestamp 
} from 'firebase/firestore';
import {
  onAuthStateChanged,
  createUserWithEmailAndPassword,
  deleteUser,
  signInWithEmailAndPassword,
  signOut,
  updatePassword,
} from 'firebase/auth';
import { 
  PlusCircle, 
  LogOut, 
  Languages, 
  CheckCircle2, 
  XCircle, 
  Clock, 
  CalendarDays,
  Pencil,
  ChevronDown, 
  Download
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import * as XLSX from 'xlsx';
import { auth, db } from './lib/firebase.ts';
import { 
  User, 
  UserRole,
  ExpenseRequest, 
  Language, 
  TRANSLATIONS, 
  ExpenseStatus 
} from './types.ts';

interface UserProfileDoc {
  uid: string;
  email: string;
  username: string;
  fullName: string;
  employeeId: string;
  role: UserRole;
}

type AdminMenuView = 'pending' | 'history';

const ALLOWED_EMPLOYEE_IDS = new Set<string>([
  '022807',
  '023038',
  'BEN0000014',
  'TG0000001',
  'BEN0000005',
  'TG0000004',
  'TG0000007',
  'TG0000002'
]);

const BOOTSTRAP_PROFILES_BY_EMAIL: Record<string, Omit<UserProfileDoc, 'uid' | 'email'>> = {
  'dave@tiens.local': {
    username: 'dave',
    fullName: '代明冬（国家经理）',
    employeeId: '023038',
    role: 'admin'
  },
  'grace@tiens.local': {
    username: 'grace',
    fullName: '魏莉（财务经理）',
    employeeId: '022807',
    role: 'employee'
  },
  'israel@tiens.local': {
    username: 'israel',
    fullName: 'D ALMEIDA AYITE ISRAEL（业务经理）',
    employeeId: 'TG0000001',
    role: 'employee'
  },
  'sonia@tiens.local': {
    username: 'sonia',
    fullName: 'KOUGBLENOU Abla Enyonam（出纳）',
    employeeId: 'TG0000002',
    role: 'employee'
  }
};

const normalizeUsername = (value: string) => value.trim().toLowerCase();
const usernameToEmail = (value: string) => `${normalizeUsername(value)}@tiens.local`;

const isValidUsername = (value: string) => /^[a-zA-Z0-9._-]{3,32}$/.test(value);

const isValidUserProfileDoc = (value: unknown): value is UserProfileDoc => {
  if (!value || typeof value !== 'object') return false;
  const profile = value as Partial<UserProfileDoc>;
  return (
    typeof profile.uid === 'string' &&
    typeof profile.email === 'string' &&
    typeof profile.username === 'string' &&
    typeof profile.fullName === 'string' &&
    typeof profile.employeeId === 'string' &&
    (profile.role === 'employee' || profile.role === 'admin')
  );
};

const getExpenseDateTimestamp = (expenseDate: string) => {
  if (!expenseDate) return 0;
  const timestamp = Date.parse(`${expenseDate}T00:00:00`);
  return Number.isNaN(timestamp) ? 0 : timestamp;
};

const getExpenseCreatedAtSeconds = (expense: ExpenseRequest) => {
  const createdAt = expense.createdAt;
  if (createdAt && typeof createdAt === 'object' && 'seconds' in createdAt) {
    const seconds = (createdAt as { seconds?: unknown }).seconds;
    if (typeof seconds === 'number') {
      return seconds;
    }
  }
  return 0;
};

const sortExpensesByDateDesc = (left: ExpenseRequest, right: ExpenseRequest) => {
  const dateDiff = getExpenseDateTimestamp(right.date) - getExpenseDateTimestamp(left.date);
  if (dateDiff !== 0) {
    return dateDiff;
  }
  return getExpenseCreatedAtSeconds(right) - getExpenseCreatedAtSeconds(left);
};

const isTimestampLike = (value: unknown): value is { toDate: () => Date } => {
  if (!value || typeof value !== 'object' || !('toDate' in value)) return false;
  return typeof (value as { toDate?: unknown }).toDate === 'function';
};

const formatReviewedAt = (value: ExpenseRequest['reviewedAt'], lang: Language) => {
  if (!isTimestampLike(value)) return '';
  return value.toDate().toLocaleString(lang === 'fr' ? 'fr-FR' : 'zh-CN', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false
  });
};

const getAuthErrorMessage = (errorCode: string, lang: Language) => {
  if (lang === 'fr') {
    if (errorCode === 'auth/invalid-credential' || errorCode === 'auth/wrong-password' || errorCode === 'auth/user-not-found') {
      return 'Nom d’utilisateur ou mot de passe incorrect.';
    }
    if (errorCode === 'auth/invalid-email') {
      return 'Adresse e-mail invalide.';
    }
    if (errorCode === 'auth/too-many-requests') {
      return 'Trop de tentatives. Veuillez réessayer plus tard.';
    }
    return 'Échec de connexion.';
  }

  if (errorCode === 'auth/invalid-credential' || errorCode === 'auth/wrong-password' || errorCode === 'auth/user-not-found') {
    return '用户名或密码错误。';
  }
  if (errorCode === 'auth/invalid-email') {
    return '账号邮箱格式无效。';
  }
  if (errorCode === 'auth/too-many-requests') {
    return '尝试次数过多，请稍后重试。';
  }
  return '登录失败。';
};

export default function App() {
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [adminView, setAdminView] = useState<AdminMenuView>('pending');
  const [lang, setLang] = useState<Language>('fr');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [showPasswordPanel, setShowPasswordPanel] = useState(false);
  const [changeUsername, setChangeUsername] = useState('');
  const [oldPassword, setOldPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [changePasswordError, setChangePasswordError] = useState('');
  const [changePasswordSuccess, setChangePasswordSuccess] = useState('');
  const [showRegisterPanel, setShowRegisterPanel] = useState(false);
  const [registerEmployeeId, setRegisterEmployeeId] = useState('');
  const [registerFullName, setRegisterFullName] = useState('');
  const [registerUsername, setRegisterUsername] = useState('');
  const [registerPassword, setRegisterPassword] = useState('');
  const [registerConfirmPassword, setRegisterConfirmPassword] = useState('');
  const [registerError, setRegisterError] = useState('');
  const [registerSuccess, setRegisterSuccess] = useState('');

  const t = TRANSLATIONS[lang];

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (firebaseUser) => {
      if (!firebaseUser || !firebaseUser.email) {
        setCurrentUser(null);
        return;
      }

      const profileSnapshot = await getDoc(doc(db, 'users', firebaseUser.uid));
      if (profileSnapshot.exists()) {
        const profileData = profileSnapshot.data();
        if (isValidUserProfileDoc(profileData)) {
          setCurrentUser({
            uid: profileData.uid,
            email: profileData.email,
            username: profileData.username,
            role: profileData.role,
            fullName: profileData.fullName,
            employeeId: profileData.employeeId
          });
          return;
        }
      }

      const emailKey = firebaseUser.email.toLowerCase();
      const bootstrapProfile = BOOTSTRAP_PROFILES_BY_EMAIL[emailKey];
      if (!bootstrapProfile) {
        setCurrentUser(null);
        setError('账号资料不存在，请联系管理员 / Profil introuvable, contactez l’administrateur');
        signOut(auth).catch((signOutError) => {
          console.error(signOutError);
        });
        return;
      }

      try {
        const profileDocRef = doc(db, 'users', firebaseUser.uid);
        if (bootstrapProfile.role === 'employee') {
          const employeeIdDocRef = doc(db, 'employeeIds', bootstrapProfile.employeeId);
          const batch = writeBatch(db);
          batch.set(profileDocRef, {
            uid: firebaseUser.uid,
            email: firebaseUser.email,
            username: bootstrapProfile.username,
            fullName: bootstrapProfile.fullName,
            employeeId: bootstrapProfile.employeeId,
            role: bootstrapProfile.role,
            createdAt: serverTimestamp()
          });
          batch.set(employeeIdDocRef, {
            employeeId: bootstrapProfile.employeeId,
            uid: firebaseUser.uid,
            createdAt: serverTimestamp()
          });
          await batch.commit();
        } else {
          await setDoc(profileDocRef, {
            uid: firebaseUser.uid,
            email: firebaseUser.email,
            username: bootstrapProfile.username,
            fullName: bootstrapProfile.fullName,
            employeeId: bootstrapProfile.employeeId,
            role: bootstrapProfile.role,
            createdAt: serverTimestamp()
          });
        }

        setCurrentUser({
          uid: firebaseUser.uid,
          email: firebaseUser.email,
          username: bootstrapProfile.username,
          role: bootstrapProfile.role,
          fullName: bootstrapProfile.fullName,
          employeeId: bootstrapProfile.employeeId
        });
      } catch (bootstrapErr) {
        console.error('Profile bootstrap failed:', bootstrapErr);
        setCurrentUser(null);
        setError('账号初始化失败，请联系管理员 / Initialisation du profil échouée');
        signOut(auth).catch((signOutError) => {
          console.error(signOutError);
        });
      }
    });

    return () => unsubscribe();
  }, []);

  useEffect(() => {
    setAdminView('pending');
  }, [currentUser?.uid]);

  const resetPasswordPanel = () => {
    setShowPasswordPanel(false);
    setChangeUsername('');
    setOldPassword('');
    setNewPassword('');
    setConfirmNewPassword('');
    setChangePasswordError('');
    setChangePasswordSuccess('');
  };

  const openPasswordPanel = () => {
    setShowRegisterPanel(false);
    setShowPasswordPanel(true);
    setChangeUsername(username.trim());
    setOldPassword('');
    setNewPassword('');
    setConfirmNewPassword('');
    setChangePasswordError('');
    setChangePasswordSuccess('');
  };

  const resetRegisterPanel = () => {
    setShowRegisterPanel(false);
    setRegisterEmployeeId('');
    setRegisterFullName('');
    setRegisterUsername('');
    setRegisterPassword('');
    setRegisterConfirmPassword('');
    setRegisterError('');
    setRegisterSuccess('');
  };

  const openRegisterPanel = () => {
    setShowPasswordPanel(false);
    setShowRegisterPanel(true);
    setRegisterEmployeeId('');
    setRegisterFullName('');
    setRegisterUsername(username.trim());
    setRegisterPassword('');
    setRegisterConfirmPassword('');
    setRegisterError('');
    setRegisterSuccess('');
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    const normalizedUsername = normalizeUsername(username);
    if (!isValidUsername(normalizedUsername)) {
      setError(lang === 'fr' ? 'Format du nom d’utilisateur invalide.' : '用户名格式无效。');
      return;
    }

    try {
      await signInWithEmailAndPassword(auth, usernameToEmail(normalizedUsername), password);
      setError('');
      setPassword('');
    } catch (err) {
      console.error(err);
      const code = err instanceof Error && 'code' in err ? String((err as { code: string }).code) : '';
      setError(getAuthErrorMessage(code, lang));
    }
  };

  const logout = async () => {
    try {
      await signOut(auth);
      setCurrentUser(null);
    } catch (err) {
      console.error(err);
      setCurrentUser(null);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetUser = normalizeUsername(changeUsername);

    if (!targetUser || !oldPassword || !newPassword || !confirmNewPassword) {
      setChangePasswordError(lang === 'fr' ? 'Veuillez remplir tous les champs.' : '请填写完整信息。');
      setChangePasswordSuccess('');
      return;
    }

    if (!isValidUsername(targetUser)) {
      setChangePasswordError(lang === 'fr' ? 'Format du nom d’utilisateur invalide.' : '用户名格式无效。');
      setChangePasswordSuccess('');
      return;
    }

    if (newPassword.length < 6) {
      setChangePasswordError(lang === 'fr' ? 'Le nouveau mot de passe doit contenir au moins 6 caractères.' : '新密码至少 6 位。');
      setChangePasswordSuccess('');
      return;
    }

    if (newPassword !== confirmNewPassword) {
      setChangePasswordError(lang === 'fr' ? 'Les deux nouveaux mots de passe ne correspondent pas.' : '两次输入的新密码不一致。');
      setChangePasswordSuccess('');
      return;
    }

    if (newPassword === oldPassword) {
      setChangePasswordError(lang === 'fr' ? 'Le nouveau mot de passe doit être différent de l’ancien.' : '新密码不能和原密码相同。');
      setChangePasswordSuccess('');
      return;
    }

    try {
      const credential = await signInWithEmailAndPassword(auth, usernameToEmail(targetUser), oldPassword);
      await updatePassword(credential.user, newPassword);
      await signOut(auth);
      setChangePasswordError('');
      setChangePasswordSuccess(lang === 'fr' ? 'Mot de passe modifié avec succès.' : '密码修改成功。请使用新密码重新登录。');
      setOldPassword('');
      setNewPassword('');
      setConfirmNewPassword('');
    } catch (err) {
      console.error(err);
      const code = err instanceof Error && 'code' in err ? String((err as { code: string }).code) : '';
      if (code === 'auth/wrong-password' || code === 'auth/invalid-credential' || code === 'auth/user-not-found') {
        setChangePasswordError(lang === 'fr' ? 'Mot de passe actuel incorrect.' : '原密码不正确。');
      } else if (code === 'auth/weak-password') {
        setChangePasswordError(lang === 'fr' ? 'Le nouveau mot de passe est trop faible.' : '新密码强度太弱。');
      } else {
        setChangePasswordError(lang === 'fr' ? 'Échec du changement de mot de passe.' : '修改密码失败。');
      }
      setChangePasswordSuccess('');
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    const normalizedUsername = normalizeUsername(registerUsername);
    const normalizedEmployeeId = registerEmployeeId.trim().toUpperCase();

    if (!normalizedEmployeeId || !registerFullName.trim() || !normalizedUsername || !registerPassword || !registerConfirmPassword) {
      setRegisterError(lang === 'fr' ? 'Veuillez remplir tous les champs.' : '请填写完整信息。');
      setRegisterSuccess('');
      return;
    }

    if (!ALLOWED_EMPLOYEE_IDS.has(normalizedEmployeeId)) {
      setRegisterError(lang === 'fr' ? 'ID employé non autorisé.' : '员工ID不在允许注册名单中。');
      setRegisterSuccess('');
      return;
    }

    if (!isValidUsername(normalizedUsername)) {
      setRegisterError(lang === 'fr' ? 'Nom d’utilisateur invalide. Utilisez 3-32 caractères: lettres, chiffres, ., _, -.' : '用户名格式不正确（3-32位，仅字母数字及 . _ -）。');
      setRegisterSuccess('');
      return;
    }

    if (registerPassword.length < 6) {
      setRegisterError(lang === 'fr' ? 'Le mot de passe doit contenir au moins 6 caractères.' : '密码至少 6 位。');
      setRegisterSuccess('');
      return;
    }

    if (registerPassword !== registerConfirmPassword) {
      setRegisterError(lang === 'fr' ? 'Les mots de passe ne correspondent pas.' : '两次密码输入不一致。');
      setRegisterSuccess('');
      return;
    }

    try {
      const email = usernameToEmail(normalizedUsername);
      const credential = await createUserWithEmailAndPassword(auth, email, registerPassword);

      const profile: UserProfileDoc = {
        uid: credential.user.uid,
        email,
        username: normalizedUsername,
        fullName: registerFullName.trim(),
        employeeId: normalizedEmployeeId,
        role: 'employee'
      };

      const userDocRef = doc(db, 'users', credential.user.uid);
      const employeeIdDocRef = doc(db, 'employeeIds', normalizedEmployeeId);
      const batch = writeBatch(db);

      batch.set(userDocRef, {
        ...profile,
        createdAt: serverTimestamp()
      });
      batch.set(employeeIdDocRef, {
        employeeId: normalizedEmployeeId,
        uid: credential.user.uid,
        createdAt: serverTimestamp()
      });

      try {
        await batch.commit();
      } catch (writeErr) {
        // Avoid leaving an auth-only account when profile/index creation fails.
        await deleteUser(credential.user).catch((cleanupErr) => {
          console.error('Failed to cleanup auth user after register failure:', cleanupErr);
        });
        throw writeErr;
      }

      await signOut(auth);
      setRegisterError('');
      setRegisterSuccess(lang === 'fr' ? 'Inscription réussie. Veuillez vous connecter.' : '注册成功，请登录。');
      setRegisterPassword('');
      setRegisterConfirmPassword('');
    } catch (err) {
      console.error(err);
      const code = err instanceof Error && 'code' in err ? String((err as { code: string }).code) : '';
      if (code === 'auth/email-already-in-use') {
        setRegisterError(lang === 'fr' ? 'Ce nom d’utilisateur existe déjà.' : '该用户名已存在。');
      } else if (code === 'auth/weak-password') {
        setRegisterError(lang === 'fr' ? 'Le mot de passe est trop faible.' : '密码强度太弱。');
      } else if (code === 'permission-denied' || code === 'PERMISSION_DENIED') {
        setRegisterError(lang === 'fr' ? 'ID employé déjà utilisé ou non autorisé.' : '员工ID已被占用或不在允许名单中。');
      } else {
        setRegisterError(lang === 'fr' ? 'Échec de l’inscription.' : '注册失败。');
      }
      setRegisterSuccess('');
    }
  };

  const toggleLang = () => setLang(prev => prev === 'fr' ? 'zh' : 'fr');

  if (!currentUser) {
    return (
      <div className="apple-ui min-h-screen bg-dark-bg flex items-center justify-center p-4">
        <button 
          onClick={toggleLang}
          className="absolute top-4 right-4 flex items-center gap-2 px-4 py-2 bg-dark-surface rounded-full shadow-sm border border-dark-border text-sm hover:bg-dark-input transition-colors text-dark-text"
        >
          <Languages className="w-4 h-4 text-blue-500" />
          {lang === 'fr' ? '中文' : 'Français'}
        </button>
        
        <motion.div 
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          className="w-full max-w-md glass-card p-10 space-y-8 shadow-2xl shadow-blue-500/5 relative overflow-hidden"
        >
          <div className="absolute top-0 left-0 w-full h-1 bg-gradient-to-r from-transparent via-blue-500 to-transparent opacity-50" />
          <div className="text-center space-y-3">
            <motion.div 
              whileHover={{ scale: 1.1 }}
              className="text-white font-semibold text-4xl mb-4 tracking-tight"
            >
              TIENS
            </motion.div>
            <h1 className="text-3xl font-bold text-white tracking-tight pb-2">{t.loginTitle}</h1>
            <p className="text-dark-text-muted text-xs font-black uppercase tracking-[0.3em] opacity-40">TOGO / 多哥</p>
          </div>

          <form onSubmit={handleLogin} className="space-y-4">
            <div className="space-y-1">
              <label className="text-xs font-bold uppercase tracking-wider text-dark-text-muted">{t.username}</label>
              <input 
                type="text"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                className="input-field w-full"
                placeholder=""
                required
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-bold uppercase tracking-wider text-dark-text-muted">{t.password}</label>
              <input 
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="input-field w-full"
                required
              />
            </div>
            {error && <p className="text-red-400 text-xs italic bg-red-950/30 p-2 rounded border border-red-900/50">{error}</p>}
            <button 
              type="submit"
              className="w-full btn-primary py-3 mt-4"
            >
              {t.login}
            </button>
            <div className="grid grid-cols-2 gap-3 mt-2">
              <button
                type="button"
                onClick={openRegisterPanel}
                className="py-3 rounded-full border border-white/20 text-dark-text font-medium hover:bg-white/5 transition-colors"
              >
                {lang === 'fr' ? 'S\'inscrire' : '注册'}
              </button>
              <button
                type="button"
                onClick={openPasswordPanel}
                className="py-3 rounded-full border border-white/20 text-dark-text font-medium hover:bg-white/5 transition-colors"
              >
                {lang === 'fr' ? 'Changer le mot de passe' : '更改密码'}
              </button>
            </div>
          </form>

          <AnimatePresence>
            {showRegisterPanel && (
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                className="fixed inset-0 z-[100] bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
              >
                <motion.div
                  initial={{ opacity: 0, scale: 0.95, y: 8 }}
                  animate={{ opacity: 1, scale: 1, y: 0 }}
                  exit={{ opacity: 0, scale: 0.95, y: 8 }}
                  className="w-full max-w-md glass-card p-6 space-y-4 border border-white/15"
                >
                  <div className="flex items-center justify-between">
                    <h2 className="text-xl font-semibold text-white">
                      {lang === 'fr' ? 'Créer un compte employé' : '注册普通员工'}
                    </h2>
                    <button
                      type="button"
                      onClick={resetRegisterPanel}
                      className="p-2 rounded-full hover:bg-white/10 transition-colors"
                    >
                      <XCircle className="w-5 h-5 text-dark-text-muted" />
                    </button>
                  </div>

                  <form onSubmit={handleRegister} className="space-y-3">
                    <div className="space-y-1">
                      <label className="text-xs font-semibold text-dark-text-muted">
                        {lang === 'fr' ? 'ID Employé' : '员工ID'}
                      </label>
                      <input
                        type="text"
                        value={registerEmployeeId}
                        onChange={(e) => setRegisterEmployeeId(e.target.value)}
                        className="input-field w-full"
                        required
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-xs font-semibold text-dark-text-muted">
                        {lang === 'fr' ? 'Nom complet' : '姓名'}
                      </label>
                      <input
                        type="text"
                        value={registerFullName}
                        onChange={(e) => setRegisterFullName(e.target.value)}
                        className="input-field w-full"
                        required
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-xs font-semibold text-dark-text-muted">
                        {lang === 'fr' ? 'Nom d\'utilisateur' : '用户名'}
                      </label>
                      <input
                        type="text"
                        value={registerUsername}
                        onChange={(e) => setRegisterUsername(e.target.value)}
                        className="input-field w-full"
                        required
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-xs font-semibold text-dark-text-muted">
                        {lang === 'fr' ? 'Mot de passe' : '密码'}
                      </label>
                      <input
                        type="password"
                        value={registerPassword}
                        onChange={(e) => setRegisterPassword(e.target.value)}
                        className="input-field w-full"
                        required
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-xs font-semibold text-dark-text-muted">
                        {lang === 'fr' ? 'Confirmer le mot de passe' : '确认密码'}
                      </label>
                      <input
                        type="password"
                        value={registerConfirmPassword}
                        onChange={(e) => setRegisterConfirmPassword(e.target.value)}
                        className="input-field w-full"
                        required
                      />
                    </div>

                    {registerError && (
                      <p className="text-red-400 text-xs bg-red-950/30 p-2 rounded border border-red-900/50">
                        {registerError}
                      </p>
                    )}
                    {registerSuccess && (
                      <p className="text-emerald-300 text-xs bg-emerald-950/30 p-2 rounded border border-emerald-900/50">
                        {registerSuccess}
                      </p>
                    )}

                    <div className="flex gap-3 pt-1">
                      <button type="submit" className="flex-1 btn-primary py-2.5">
                        {lang === 'fr' ? 'Créer le compte' : '注册'}
                      </button>
                      <button
                        type="button"
                        onClick={resetRegisterPanel}
                        className="flex-1 py-2.5 rounded-full border border-white/20 text-dark-text hover:bg-white/5 transition-colors"
                      >
                        {lang === 'fr' ? 'Annuler' : '取消'}
                      </button>
                    </div>
                  </form>
                </motion.div>
              </motion.div>
            )}

            {showPasswordPanel && (
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                className="fixed inset-0 z-[100] bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
              >
                <motion.div
                  initial={{ opacity: 0, scale: 0.95, y: 8 }}
                  animate={{ opacity: 1, scale: 1, y: 0 }}
                  exit={{ opacity: 0, scale: 0.95, y: 8 }}
                  className="w-full max-w-md glass-card p-6 space-y-4 border border-white/15"
                >
                  <div className="flex items-center justify-between">
                    <h2 className="text-xl font-semibold text-white">
                      {lang === 'fr' ? 'Changer le mot de passe' : '更改密码'}
                    </h2>
                    <button
                      type="button"
                      onClick={resetPasswordPanel}
                      className="p-2 rounded-full hover:bg-white/10 transition-colors"
                    >
                      <XCircle className="w-5 h-5 text-dark-text-muted" />
                    </button>
                  </div>

                  <form onSubmit={handleChangePassword} className="space-y-3">
                    <div className="space-y-1">
                      <label className="text-xs font-semibold text-dark-text-muted">
                        {lang === 'fr' ? 'Nom d\'utilisateur' : '用户名'}
                      </label>
                      <input
                        type="text"
                        value={changeUsername}
                        onChange={(e) => setChangeUsername(e.target.value)}
                        className="input-field w-full"
                        required
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-xs font-semibold text-dark-text-muted">
                        {lang === 'fr' ? 'Mot de passe actuel' : '原密码'}
                      </label>
                      <input
                        type="password"
                        value={oldPassword}
                        onChange={(e) => setOldPassword(e.target.value)}
                        className="input-field w-full"
                        required
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-xs font-semibold text-dark-text-muted">
                        {lang === 'fr' ? 'Nouveau mot de passe' : '新密码'}
                      </label>
                      <input
                        type="password"
                        value={newPassword}
                        onChange={(e) => setNewPassword(e.target.value)}
                        className="input-field w-full"
                        required
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-xs font-semibold text-dark-text-muted">
                        {lang === 'fr' ? 'Confirmer le nouveau mot de passe' : '确认新密码'}
                      </label>
                      <input
                        type="password"
                        value={confirmNewPassword}
                        onChange={(e) => setConfirmNewPassword(e.target.value)}
                        className="input-field w-full"
                        required
                      />
                    </div>

                    {changePasswordError && (
                      <p className="text-red-400 text-xs bg-red-950/30 p-2 rounded border border-red-900/50">
                        {changePasswordError}
                      </p>
                    )}
                    {changePasswordSuccess && (
                      <p className="text-emerald-300 text-xs bg-emerald-950/30 p-2 rounded border border-emerald-900/50">
                        {changePasswordSuccess}
                      </p>
                    )}

                    <div className="flex gap-3 pt-1">
                      <button type="submit" className="flex-1 btn-primary py-2.5">
                        {lang === 'fr' ? 'Confirmer' : '确认修改'}
                      </button>
                      <button
                        type="button"
                        onClick={resetPasswordPanel}
                        className="flex-1 py-2.5 rounded-full border border-white/20 text-dark-text hover:bg-white/5 transition-colors"
                      >
                        {lang === 'fr' ? 'Annuler' : '取消'}
                      </button>
                    </div>
                  </form>
                </motion.div>
              </motion.div>
            )}
          </AnimatePresence>
        </motion.div>
      </div>
    );
  }

  return (
    <div className="apple-ui reference-shell min-h-screen bg-dark-bg text-dark-text md:flex font-sans">
      {/* Sidebar for Desktop */}
      <aside className="reference-sidebar hidden md:flex w-72 bg-dark-sidebar border-r border-dark-border flex-col sticky top-0 h-screen overflow-hidden">
        <div className="p-8 flex-1 space-y-10">
          {/* Logo Section */}
          <div className="flex items-center gap-4 group cursor-pointer mb-12">
            <span className="text-3xl font-semibold tracking-tight text-white group-hover:text-blue-300 transition-colors">TIENS</span>
          </div>

          {/* Session Profile Section */}
          <div className="space-y-4">
            <div className="text-[10px] text-dark-text-muted uppercase font-bold tracking-[0.15em] opacity-40">SESSION PROFILE</div>
            <div className="reference-profile-card flex items-center gap-3 p-1">
              <div className="w-12 h-12 rounded-2xl bg-dark-surface border border-dark-border flex items-center justify-center font-bold text-blue-400 text-lg shadow-xl shrink-0">
                {currentUser.username[0]}
              </div>
              <div className="min-w-0">
                <div className="text-base font-bold text-white leading-tight truncate">{currentUser.username}</div>
                <div className="flex items-center gap-2 mt-1">
                  <div className={`w-2 h-2 rounded-full shrink-0 ${currentUser.role === 'admin' ? 'bg-amber-500 shadow-[0_0_8px_rgba(245,158,11,0.6)]' : 'bg-emerald-500 shadow-[0_0_8px_rgba(16,185,129,0.6)]'}`} />
                  <div className="text-[10px] text-dark-text-muted font-black uppercase tracking-tight truncate">
                    {currentUser.role === 'admin' ? 'Admin' : 'Employee'}
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Navigation Menu */}
          <nav className="space-y-2 pt-4">
            <div className="text-[10px] text-dark-text-muted uppercase font-bold tracking-[0.15em] opacity-40 px-2 mb-4">MENU</div>
            {currentUser.role === 'admin' ? (
              <>
                <button
                  onClick={() => setAdminView('pending')}
                  className={`reference-menu-btn w-full text-left px-5 py-3.5 rounded-xl font-bold flex items-center gap-4 transition-all duration-300 group ${adminView === 'pending' ? 'active-menu-item' : 'text-dark-text-muted hover:text-white hover:bg-blue-600/10 border border-transparent'}`}
                >
                  <div className="p-1.5 bg-blue-600/30 rounded-lg group-hover:bg-blue-600/50 transition-colors">
                    <Clock className="w-4 h-4 text-blue-400" />
                  </div>
                  <span className="text-sm">{t.pending}</span>
                </button>
                <button
                  onClick={() => setAdminView('history')}
                  className={`reference-menu-btn w-full text-left px-5 py-3.5 rounded-xl font-bold flex items-center gap-4 transition-all duration-300 group ${adminView === 'history' ? 'active-menu-item' : 'text-dark-text-muted hover:text-white hover:bg-blue-600/10 border border-transparent'}`}
                >
                  <div className="p-1.5 bg-blue-600/30 rounded-lg group-hover:bg-blue-600/50 transition-colors">
                    <CheckCircle2 className="w-4 h-4 text-blue-400" />
                  </div>
                  <span className="text-sm">{lang === 'fr' ? 'Historique des audits' : '历史审核'}</span>
                </button>
              </>
            ) : (
              <button className="reference-menu-btn w-full text-left px-5 py-3.5 rounded-xl active-menu-item font-bold flex items-center gap-4 transition-all duration-300 group">
                <div className="p-1.5 bg-blue-600/30 rounded-lg group-hover:bg-blue-600/50 transition-colors">
                  <Clock className="w-4 h-4 text-blue-400" />
                </div>
                <span className="text-sm">{t.submitRequest}</span>
              </button>
            )}
          </nav>
        </div>

        {/* Bottom Section */}
        <div className="p-8 space-y-8 border-t border-dark-border/30">
          <div className="reference-lang-switch flex bg-dark-input/50 rounded-xl p-1.5 border border-dark-border/50 shadow-inner backdrop-blur glass">
            <button 
              onClick={() => setLang('fr')}
              className={`flex-1 py-1.5 text-[11px] font-black tracking-widest rounded-lg transition-all duration-300 ${lang === 'fr' ? 'bg-blue-600 text-white shadow-lg' : 'text-dark-text-muted hover:text-white'}`}
            >
              FR
            </button>
            <button 
              onClick={() => setLang('zh')}
              className={`flex-1 py-1.5 text-[11px] font-black tracking-widest rounded-lg transition-all duration-300 ${lang === 'zh' ? 'bg-blue-600 text-white shadow-lg' : 'text-dark-text-muted hover:text-white'}`}
            >
              中文
            </button>
          </div>
          
          <button 
            onClick={logout}
            className="reference-logout-btn w-full flex items-center justify-start gap-4 py-2 px-2 text-red-500/80 hover:text-red-400 transition-colors font-bold text-sm group"
          >
            <div className="p-2 bg-red-500/5 rounded-xl group-hover:bg-red-500/10 border border-red-500/10 transition-colors">
              <LogOut className="w-4 h-4" />
            </div>
            {lang === 'fr' ? 'Quitter la session' : '退出登录'}
          </button>
        </div>
      </aside>

      {/* Mobile Header */}
      <header className="md:hidden glass-card !rounded-none border-b border-white/10 px-6 py-5 flex items-center justify-between sticky top-0 z-50">
        <div className="flex items-center gap-4 group">
          <span className="text-2xl font-semibold tracking-tight text-white">TIENS</span>
          <div className="flex flex-col">
            <h2 className="font-black text-white text-sm tracking-tight leading-none mb-1">{currentUser.username}</h2>
            <span className="text-[9px] text-dark-text-muted font-bold uppercase tracking-widest opacity-60">{currentUser.role}</span>
          </div>
        </div>
        
        <div className="flex items-center gap-3">
          <motion.button whileTap={{ scale: 0.9 }} onClick={toggleLang} className="p-2.5 bg-white/5 rounded-xl border border-white/5 text-dark-text-muted"><Languages className="w-5 h-5" /></motion.button>
          <motion.button whileTap={{ scale: 0.9 }} onClick={logout} className="p-2.5 bg-red-900/10 rounded-xl border border-red-900/20 text-red-400 ml-1"><LogOut className="w-5 h-5" /></motion.button>
        </div>
      </header>

      <main className="reference-main flex-1 p-6 md:p-14 max-w-7xl mx-auto w-full lg:ml-0 overflow-y-auto">
        <div className="reference-page-header mb-12 hidden md:block">
          <h1 className="reference-page-title text-[34px] font-bold text-white mb-2 leading-tight tracking-tight">
            {currentUser.role === 'admin' ? (lang === 'fr' ? 'Centre d\'approbation' : 'Approval Center') : (lang === 'fr' ? 'Tableau de bord' : 'Dashboard')}
          </h1>
          <p className="text-dark-text-muted text-base font-medium opacity-60">{lang === 'fr' ? 'Gérez vos demandes de remboursement.' : '管理你的费用申请'}</p>
        </div>
        {currentUser.role === 'admin' ? (
          <AdminDashboard currentUser={currentUser} lang={lang} view={adminView} />
        ) : (
          <EmployeeDashboard currentUser={currentUser} lang={lang} />
        )}
      </main>
    </div>
  );
}

function EmployeeDashboard({ currentUser, lang }: { currentUser: User, lang: Language }) {
  const [activeTab, setActiveTab] = useState<'pending' | 'processed'>('pending');
  const [showForm, setShowForm] = useState(false);
  const [editingExpense, setEditingExpense] = useState<ExpenseRequest | null>(null);
  const [expenses, setExpenses] = useState<ExpenseRequest[]>([]);
  const t = TRANSLATIONS[lang];

  useEffect(() => {
    const q = query(
      collection(db, 'expenses'),
      where('ownerUid', '==', currentUser.uid)
    );
    
    const unsubscribe = onSnapshot(q, (snapshot) => {
      const data = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as ExpenseRequest));
      const sorted = data.sort(sortExpensesByDateDesc);
      setExpenses(sorted);
    });

    return () => unsubscribe();
  }, [currentUser.uid]);

  const filteredExpenses = useMemo(() => {
    if (activeTab === 'pending') {
      return expenses.filter(e => e.status === 'pending');
    }
    return expenses.filter(e => e.status !== 'pending');
  }, [expenses, activeTab]);

  return (
    <div className="space-y-10">
      <div className="flex flex-col md:flex-row items-center justify-between gap-8 bg-dark-sidebar/40 p-6 rounded-[24px] border border-dark-border shadow-xl backdrop-blur-md">
        <div className="flex bg-dark-input/80 backdrop-blur p-1.5 rounded-2xl border border-white/5 shadow-2xl relative">
          <div className="absolute inset-0 bg-blue-500/5 blur-xl rounded-full opacity-30 pointer-events-none" />
          <button 
            onClick={() => setActiveTab('pending')}
            className={`relative px-10 py-3 rounded-xl text-[11px] font-black tracking-[0.2em] transition-all duration-500 ${activeTab === 'pending' ? 'bg-blue-600 text-white shadow-lg shadow-blue-600/30' : 'text-dark-text-muted hover:text-white'}`}
          >
            {t.pending.toUpperCase()}
          </button>
          <button 
            onClick={() => setActiveTab('processed')}
            className={`relative px-10 py-3 rounded-xl text-[11px] font-black tracking-[0.2em] transition-all duration-500 ${activeTab === 'processed' ? 'bg-blue-600 text-white shadow-lg shadow-blue-600/30' : 'text-dark-text-muted hover:text-white'}`}
          >
            {t.processed.toUpperCase()}
          </button>
        </div>
        
        <motion.button 
          type="button"
          whileHover={{ scale: 1.02, y: -2 }}
          whileTap={{ scale: 0.98 }}
          onClick={() => {
            setEditingExpense(null);
            setShowForm(true);
          }}
          className="relative z-10 w-full md:w-auto flex items-center justify-center gap-4 px-10 py-4.5 bg-blue-600 text-white rounded-2xl shadow-2xl shadow-blue-600/30 hover:bg-blue-500 transition-all font-black text-xs tracking-[0.2em] uppercase"
        >
          <PlusCircle className="w-5 h-5" />
          {t.submitRequest}
        </motion.button>
      </div>

      <AnimatePresence>
        {showForm && (
          <ExpenseForm 
            currentUser={currentUser} 
            initialExpense={editingExpense ?? undefined}
            onClose={() => {
              setShowForm(false);
              setEditingExpense(null);
            }} 
            lang={lang} 
          />
        )}
      </AnimatePresence>

      <div className="glass-card min-h-[400px] flex items-center justify-center p-12 overflow-hidden group">
        <div className="absolute inset-0 bg-blue-600/[0.01] opacity-0 group-hover:opacity-100 transition-opacity duration-1000 pointer-events-none" />
        
        {filteredExpenses.length === 0 ? (
          <div className="text-center space-y-6 relative max-w-sm">
            <div className="relative">
              <div className="absolute -inset-4 bg-blue-500/10 blur-3xl opacity-20 rounded-full animate-pulse" />
              <div className="w-24 h-24 bg-dark-surface border border-white/5 mx-auto rounded-3xl flex items-center justify-center shadow-2xl relative">
                <Clock className="w-10 h-10 text-dark-text-muted opacity-30" />
              </div>
            </div>
            <div className="space-y-2">
              <h3 className="text-xl font-bold text-white tracking-tight">{t.noRequests}</h3>
              <p className="text-dark-text-muted text-sm leading-relaxed font-medium opacity-60">
                {lang === 'fr' ? 'Vous n\'avez aucune demande dans cette catégorie pour le moment.' : '您在此类别中暂无报销申请。'}
              </p>
            </div>
          </div>
        ) : (
          <div className="w-full grid gap-6 self-start">
            {filteredExpenses.map((expense) => (
              <ExpenseCard
                key={expense.id}
                expense={expense}
                lang={lang}
                isEmployee
                onEditResubmit={(targetExpense) => {
                  setEditingExpense(targetExpense);
                  setShowForm(true);
                }}
              />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function AdminDashboard({ currentUser, lang, view }: { currentUser: User, lang: Language, view: AdminMenuView }) {
  const [expenses, setExpenses] = useState<ExpenseRequest[]>([]);
  const [showForm, setShowForm] = useState(false);
  const t = TRANSLATIONS[lang];

  useEffect(() => {
    const q = query(collection(db, 'expenses'));

    const unsubscribe = onSnapshot(q, (snapshot) => {
      const data = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as ExpenseRequest));
      const sorted = data.sort(sortExpensesByDateDesc);
      setExpenses(sorted);
    });

    return () => unsubscribe();
  }, []);

  const pendingExpenses = useMemo(() => expenses.filter((expense) => expense.status === 'pending'), [expenses]);
  const historyExpenses = useMemo(
    () => expenses.filter((expense) => expense.status !== 'pending' && expense.reviewedBy === currentUser.uid),
    [expenses, currentUser.uid]
  );
  const approvedCount = useMemo(() => historyExpenses.filter((expense) => expense.status === 'approved').length, [historyExpenses]);
  const rejectedCount = useMemo(() => historyExpenses.filter((expense) => expense.status === 'rejected').length, [historyExpenses]);
  const visibleExpenses = view === 'pending' ? pendingExpenses : historyExpenses;

  const exportToExcel = () => {
    if (visibleExpenses.length === 0) return;

    const columns = [
      { key: 'branch', label: t.branch, width: 22 },
      { key: 'employeeId', label: t.employeeId, width: 16 },
      { key: 'employeeFullName', label: t.fullName, width: 24 },
      { key: 'date', label: t.date, width: 14 },
      { key: 'paymentDate', label: t.paymentDate, width: 16 },
      { key: 'category', label: t.category, width: 22 },
      { key: 'amountCFA', label: t.amountCFA, width: 16 },
      { key: 'amountUSD', label: t.amountUSD, width: 14 },
      { key: 'amountRMB', label: t.amountRMB, width: 14 },
      { key: 'background', label: t.background, width: 36 },
      { key: 'goal', label: t.goal, width: 32 },
      { key: 'supplementary', label: t.supplementary, width: 28 },
      { key: 'calculationBasis', label: t.calculationBasis, width: 24 },
      { key: 'budgetSource', label: t.budgetSource, width: 22 },
      { key: 'costAttribution', label: t.costAttribution, width: 24 },
      { key: 'remarks', label: t.remarks, width: 28 }
    ] as const;

    const rows = visibleExpenses.map((e) => ({
      branch: e.branch,
      employeeId: e.employeeId,
      employeeFullName: e.employeeFullName,
      date: e.date,
      paymentDate: e.paymentDate,
      category: t.categories[e.category as keyof typeof t.categories] || e.category,
      amountCFA: e.amountCFA,
      amountUSD: e.amountUSD,
      amountRMB: e.amountRMB ?? '',
      background: e.background,
      goal: e.goal,
      supplementary: e.supplementary || '',
      calculationBasis: e.calculationBasis || '',
      budgetSource: e.budgetSource || '',
      costAttribution: e.costAttribution || '',
      remarks: e.remarks || ''
    }));

    const exportDate = new Date().toISOString().split('T')[0];
    const title = view === 'pending'
      ? (lang === 'fr' ? 'Demandes en attente d\'approbation' : '待审核报销明细')
      : (lang === 'fr' ? 'Historique des décisions d\'audit' : '历史审核明细');
    const generatedAt = lang === 'fr' ? `Date d'export: ${exportDate}` : `导出日期: ${exportDate}`;

    const header = columns.map((col) => col.label);
    const body = rows.map((row) => columns.map((col) => row[col.key]));
    const worksheet = XLSX.utils.aoa_to_sheet([
      [title],
      [generatedAt],
      [],
      header,
      ...body
    ]);

    const lastColIndex = columns.length - 1;
    const headerRowNumber = 4;
    const dataStartRowNumber = headerRowNumber + 1;
    const dataEndRowNumber = dataStartRowNumber + rows.length - 1;

    worksheet['!cols'] = columns.map((col) => ({ wch: col.width }));
    worksheet['!merges'] = [{
      s: { r: 0, c: 0 },
      e: { r: 0, c: lastColIndex }
    }];
    worksheet['!autofilter'] = {
      ref: `A${headerRowNumber}:${XLSX.utils.encode_col(lastColIndex)}${headerRowNumber}`
    };
    worksheet['!rows'] = [{ hpt: 24 }, { hpt: 18 }, { hpt: 10 }];

    const amountColumns = [6, 7, 8];
    for (let row = dataStartRowNumber; row <= dataEndRowNumber; row += 1) {
      for (const col of amountColumns) {
        const cellRef = `${XLSX.utils.encode_col(col)}${row}`;
        const cell = worksheet[cellRef];
        if (cell && typeof cell.v === 'number') {
          cell.z = '#,##0.00';
        }
      }
    }

    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, 'Expenses');
    
    const fileName = `Expense_Audit_${exportDate}.xlsx`;
    XLSX.writeFile(workbook, fileName);
  };

  return (
    <div className="reference-admin space-y-10">
      <div className="reference-admin-toolbar flex flex-col md:flex-row items-center justify-between gap-8 bg-dark-sidebar/40 p-6 rounded-[24px] border border-dark-border shadow-xl backdrop-blur-md">
        <div className="reference-toolbar-left flex flex-col sm:flex-row items-start sm:items-center gap-5 flex-1">
          <div className="reference-pending-chip flex items-center gap-5">
            <div className="reference-pending-icon w-11 h-11 bg-amber-500/10 border border-amber-500/20 rounded-xl flex items-center justify-center shadow-lg shadow-amber-900/5">
              {view === 'pending' ? (
                <Clock className="w-5 h-5 text-amber-500" />
              ) : (
                <CheckCircle2 className="w-5 h-5 text-emerald-400" />
              )}
            </div>
            <h2 className="reference-pending-title text-2xl font-bold text-white tracking-tight">
              {view === 'pending' ? t.pending : (lang === 'fr' ? 'Historique des audits' : '历史审核')}
            </h2>
          </div>
          <div className="reference-toolbar-tools flex items-center gap-4">
            <div className="reference-count-pill bg-dark-input/50 border border-dark-border px-5 py-2 rounded-full shadow-inner">
              <span className="text-amber-500 font-bold text-xs tracking-widest flex items-center gap-2">
                <span className="w-1.5 h-1.5 bg-amber-500 rounded-full animate-pulse shadow-[0_0_8px_rgba(245,158,11,1)]"></span>
                {visibleExpenses.length} {lang === 'fr' ? 'DEMANDES' : '申请'}
              </span>
            </div>
            {view === 'history' && (
              <div className="reference-count-pill bg-dark-input/50 border border-dark-border px-5 py-2 rounded-full shadow-inner">
                <span className="text-emerald-400 font-bold text-xs tracking-widest">{lang === 'fr' ? 'APPROUVÉ' : '通过'} {approvedCount}</span>
              </div>
            )}
            {view === 'history' && (
              <div className="reference-count-pill bg-dark-input/50 border border-dark-border px-5 py-2 rounded-full shadow-inner">
                <span className="text-rose-400 font-bold text-xs tracking-widest">{lang === 'fr' ? 'REJETÉ' : '驳回'} {rejectedCount}</span>
              </div>
            )}
            
            <motion.button
              whileHover={visibleExpenses.length > 0 ? { scale: 1.05 } : {}}
              whileTap={visibleExpenses.length > 0 ? { scale: 0.95 } : {}}
              onClick={exportToExcel}
              disabled={visibleExpenses.length === 0}
              className={`reference-export-btn flex items-center gap-2 px-5 py-2.5 rounded-full text-[10px] font-black uppercase tracking-widest transition-all shadow-lg ${
                visibleExpenses.length > 0 
                ? "bg-emerald-600 text-white shadow-emerald-900/20 hover:bg-emerald-500 cursor-pointer" 
                : "bg-dark-input text-dark-text-muted border border-white/5 opacity-50 cursor-not-allowed"
              }`}
            >
              <Download className="w-3.5 h-3.5" />
              {t.exportAudit}
            </motion.button>
          </div>
        </div>

        <motion.button 
          type="button"
          whileHover={{ scale: 1.02, y: -2 }}
          whileTap={{ scale: 0.98 }}
          onClick={() => setShowForm(true)}
          className="reference-primary-cta relative z-10 w-full md:w-auto flex items-center justify-center gap-4 px-10 py-4.5 bg-blue-600 text-white rounded-2xl shadow-2xl shadow-blue-600/30 hover:bg-blue-500 transition-all font-black text-xs tracking-[0.2em] uppercase"
        >
          <PlusCircle className="w-5 h-5" />
          {t.submitRequest}
        </motion.button>
      </div>

      <AnimatePresence>
        {showForm && (
          <ExpenseForm 
            currentUser={currentUser} 
            onClose={() => setShowForm(false)} 
            lang={lang} 
          />
        )}
      </AnimatePresence>

      <div className="reference-empty-card glass-card min-h-[500px] flex items-center justify-center p-12 relative overflow-hidden group">
        <div className="absolute inset-0 bg-blue-600/[0.02] opacity-0 group-hover:opacity-100 transition-opacity duration-1000 pointer-events-none" />
        
        {visibleExpenses.length === 0 ? (
          <div className="reference-empty-content text-center space-y-6 relative max-w-sm">
            <div className="reference-empty-illus relative">
              <div className="absolute -inset-4 bg-blue-500/10 blur-3xl opacity-20 rounded-full animate-pulse" />
              <div className="reference-empty-icon w-24 h-24 bg-dark-surface border border-white/5 mx-auto rounded-3xl flex items-center justify-center shadow-2xl relative">
                <PlusCircle className="w-10 h-10 text-dark-text-muted opacity-30" />
              </div>
            </div>
            <div className="space-y-2">
              <h3 className="text-xl font-bold text-white tracking-tight">{lang === 'fr' ? 'Aucune demande' : '未找到申请'}</h3>
              <p className="text-dark-text-muted text-sm leading-relaxed font-medium opacity-60">
                {view === 'pending'
                  ? (lang === 'fr' ? 'Il n\'y a aucune demande en attente d\'approbation pour le moment.' : '当前没有待审核的报销申请。')
                  : (lang === 'fr' ? 'Aucun historique d\'approbation/rejet pour le moment.' : '当前没有已通过或已驳回的记录。')}
              </p>
            </div>
          </div>
        ) : (
          <div className="w-full grid gap-6 self-start">
            {visibleExpenses.map((expense) => (
              <ExpenseCard key={expense.id} expense={expense} lang={lang} isAdmin adminUser={currentUser} />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function ExpenseForm({
  currentUser,
  onClose,
  lang,
  initialExpense
}: {
  currentUser: User,
  onClose: () => void,
  lang: Language,
  initialExpense?: ExpenseRequest
}) {
  const t = TRANSLATIONS[lang];
  const [loading, setLoading] = useState(false);
  const isEditingResubmit = Boolean(initialExpense?.id);
  const [formData, setFormData] = useState(() => ({
    branch: initialExpense?.branch ?? 'TOGO/多哥',
    date: initialExpense?.date ?? new Date().toISOString().split('T')[0],
    paymentDate: initialExpense?.paymentDate ?? '',
    amountCFA: initialExpense?.amountCFA ?? 0,
    amountRMB: initialExpense?.amountRMB ?? 0,
    category: initialExpense?.category ?? '',
    background: initialExpense?.background ?? '',
    goal: initialExpense?.goal ?? '',
    supplementary: initialExpense?.supplementary ?? '',
    calculationBasis: initialExpense?.calculationBasis ?? '',
    budgetSource: initialExpense?.budgetSource ?? '',
    costAttribution: initialExpense?.costAttribution ?? '',
    remarks: initialExpense?.remarks ?? ''
  }));

  const exchangeRate = 660;
  const paymentDateInputRef = useRef<HTMLInputElement | null>(null);
  const amountUSD = useMemo(() => {
    return Number((formData.amountCFA / exchangeRate).toFixed(2));
  }, [formData.amountCFA]);

  const openPaymentDatePicker = () => {
    const input = paymentDateInputRef.current as (HTMLInputElement & { showPicker?: () => void }) | null;
    if (!input) return;

    if (typeof input.showPicker === 'function') {
      input.showPicker();
      return;
    }

    input.focus();
    input.click();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    try {
      const payload = {
        employeeName: currentUser.username,
        ownerUid: currentUser.uid,
        ownerEmail: currentUser.email,
        employeeFullName: currentUser.fullName,
        employeeId: currentUser.employeeId,
        branch: formData.branch,
        date: formData.date,
        paymentDate: formData.paymentDate,
        amountCFA: formData.amountCFA,
        amountUSD: amountUSD,
        amountRMB: formData.amountRMB,
        category: formData.category,
        background: formData.background,
        goal: formData.goal,
        purpose: formData.goal,
        supplementary: formData.supplementary,
        calculationBasis: formData.calculationBasis,
        budgetSource: formData.budgetSource,
        costAttribution: formData.costAttribution,
        remarks: formData.remarks,
        status: 'pending' as ExpenseStatus
      };

      if (isEditingResubmit && initialExpense?.id) {
        await updateDoc(doc(db, 'expenses', initialExpense.id), {
          ...payload,
          resubmittedAt: serverTimestamp()
        });
      } else {
        await addDoc(collection(db, 'expenses'), {
          ...payload,
          createdAt: serverTimestamp()
        });
      }

      onClose();
    } catch (err) {
      console.error(err);
      const message = err instanceof Error ? err.message : 'Unknown error';
      const title = isEditingResubmit ? '重新提交失败' : '提交失败';
      alert(`${title}: ${message}`);
    } finally {
      setLoading(false);
    }
  };

  return (
    <motion.div 
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="apple-form-backdrop fixed inset-0 z-[80] flex items-center justify-center p-4 bg-dark-bg/80 backdrop-blur-md overflow-y-auto"
    >
      <motion.div 
        initial={{ opacity: 0, scale: 0.95 }}
        animate={{ opacity: 1, scale: 1 }}
        exit={{ opacity: 0, scale: 0.95 }}
        className="apple-form-modal glass-card w-full max-w-4xl my-8 overflow-hidden shadow-2xl shadow-black relative"
      >
        <div className="px-8 py-5 border-b border-white/5 flex items-center justify-between bg-white/5 apple-form-header">
          <div className="flex flex-col">
            <h3 className="font-bold text-white text-xl tracking-tight leading-none">
              {isEditingResubmit ? (lang === 'fr' ? 'Modifier et resoumettre' : '编辑并重新提交') : t.submitRequest}
            </h3>
            <p className="text-[10px] text-dark-text-muted uppercase mt-2 tracking-widest font-black opacity-40">Afrique Région TOGO / 非洲区域TOGO分公司费用申请</p>
          </div>
          <button onClick={onClose} className="p-2 hover:bg-white/10 rounded-full transition-colors group">
            <XCircle className="w-6 h-6 text-dark-text-muted group-hover:text-white" />
          </button>
        </div>
        
        <form onSubmit={handleSubmit} className="apple-form-scroll p-8 max-h-[80vh] overflow-y-auto custom-scrollbar">
          <div className="apple-form-grid grid grid-cols-1 md:grid-cols-2 gap-px bg-dark-border border border-dark-border rounded-xl overflow-hidden mb-8">
            {/* Row 1 */}
            <div className="bg-dark-surface p-4 flex flex-col gap-2">
              <label className="text-[10px] font-black uppercase tracking-[0.2em] text-dark-text-muted opacity-60">{t.branch}</label>
              <input readOnly value={formData.branch} className="bg-transparent text-white font-bold outline-none" />
            </div>
            <div className="bg-dark-surface p-4 flex flex-col gap-2">
              <label className="text-[10px] font-black uppercase tracking-[0.2em] text-dark-text-muted opacity-60">{t.employeeId}</label>
              <input readOnly value={currentUser.employeeId} className="bg-transparent text-white font-bold outline-none" />
            </div>

            {/* Row 2 */}
            <div className="bg-dark-surface p-4 flex flex-col gap-2 border-t border-dark-border">
              <label className="text-[10px] font-black uppercase tracking-[0.2em] text-dark-text-muted opacity-60">{t.fullName}</label>
              <input readOnly value={currentUser.fullName} className="bg-transparent text-white font-bold outline-none" />
            </div>
            <div className="bg-dark-surface p-4 flex flex-col gap-2 border-t border-dark-border">
              <label className="text-[10px] font-black uppercase tracking-[0.2em] text-dark-text-muted opacity-60">{t.date}</label>
              <input readOnly value={formData.date} className="bg-transparent text-white font-bold outline-none font-mono" />
            </div>

            {/* Row 3 - Full Width */}
            <div className="bg-dark-surface p-4 flex flex-col gap-2 md:col-span-2 border-t border-dark-border">
              <label className="text-[10px] font-black uppercase tracking-[0.2em] text-blue-400">{t.background} *</label>
              <textarea 
                required
                value={formData.background}
                onChange={(e) => setFormData({ ...formData, background: e.target.value })}
                className="bg-dark-input/50 border border-white/5 rounded-lg p-3 text-white text-sm focus:border-blue-500/50 outline-none min-h-[80px] resize-none"
                placeholder={lang === 'fr' ? 'Saisissez le contexte...' : '输入事由及背景...'}
              />
            </div>

            {/* Row 4 - Full Width */}
            <div className="bg-dark-surface p-4 flex flex-col gap-2 md:col-span-2 border-t border-dark-border">
              <label className="text-[10px] font-black uppercase tracking-[0.2em] text-blue-400">{t.goal} *</label>
              <textarea 
                required
                value={formData.goal}
                onChange={(e) => setFormData({ ...formData, goal: e.target.value })}
                className="bg-dark-input/50 border border-white/5 rounded-lg p-3 text-white text-sm focus:border-blue-500/50 outline-none min-h-[80px] resize-none"
                placeholder={lang === 'fr' ? 'Saisissez l\'usage ou l\'objectif...' : '输入用途或目的...'}
              />
            </div>

            {/* Category selection */}
            <div className="bg-dark-surface p-4 flex flex-col gap-2 md:col-span-2 border-t border-dark-border">
              <label className="text-[10px] font-black uppercase tracking-[0.2em] text-dark-text-muted opacity-60">{t.category}</label>
              <select 
                required
                value={formData.category}
                onChange={(e) => setFormData({ ...formData, category: e.target.value })}
                className="bg-dark-input/50 border border-white/5 rounded-lg p-3 text-white text-sm focus:border-blue-500/50 outline-none cursor-pointer"
              >
                <option value="" disabled>{t.selectCategory}</option>
                {Object.entries(t.categories).map(([key, value]) => (
                  <option key={key} value={key} className="bg-dark-surface">{value as string}</option>
                ))}
              </select>
            </div>

            {/* Row 5 - Full Width */}
            <div className="bg-dark-surface p-4 flex flex-col gap-2 md:col-span-2 border-t border-dark-border">
              <label className="text-[10px] font-black uppercase tracking-[0.2em] text-dark-text-muted opacity-60">{t.supplementary}</label>
              <textarea 
                value={formData.supplementary}
                onChange={(e) => setFormData({ ...formData, supplementary: e.target.value })}
                className="bg-dark-input/50 border border-white/5 rounded-lg p-3 text-white text-sm focus:border-blue-500/50 outline-none min-h-[60px] resize-none"
              />
            </div>

            {/* Row 6 */}
            <div className="bg-dark-surface p-4 flex flex-col gap-2 border-t border-dark-border">
              <label className="text-[10px] font-black uppercase tracking-[0.2em] text-blue-400">{t.amountCFA} *</label>
              <div className="relative group">
                <input 
                  type="number"
                  required
                  min="0"
                  value={formData.amountCFA || ''}
                  onChange={(e) => setFormData({ ...formData, amountCFA: Number(e.target.value) })}
                  className="bg-transparent text-white font-mono font-bold text-lg outline-none w-full pr-12"
                  placeholder="0"
                />
                <span className="absolute right-0 top-1 text-[10px] text-blue-500 font-black opacity-40">XOF</span>
              </div>
            </div>
            <div className="bg-dark-surface/50 p-4 flex flex-col gap-2 border-t border-dark-border border-l border-dark-border">
              <label className="text-[10px] font-black uppercase tracking-[0.2em] text-dark-text-muted opacity-40">
                {t.amountUSD} ({lang === 'fr' ? `Taux de change : ${exchangeRate}` : `汇率：${exchangeRate}`})
              </label>
              <div className="text-white font-mono font-bold text-lg">${amountUSD}</div>
            </div>

            {/* Row 7 */}
            <div className="bg-dark-surface p-4 flex flex-col gap-2 border-t border-dark-border">
              <label className="text-[10px] font-black uppercase tracking-[0.2em] text-dark-text-muted opacity-60">{t.amountRMB}</label>
              <input 
                type="number"
                min="0"
                value={formData.amountRMB || ''}
                onChange={(e) => setFormData({ ...formData, amountRMB: Number(e.target.value) })}
                className="bg-transparent text-white font-mono font-bold text-lg outline-none w-full"
                placeholder="0"
              />
            </div>
            <div className="bg-dark-surface p-4 flex flex-col gap-2 border-t border-dark-border border-l border-dark-border">
              <label className="text-[10px] font-black uppercase tracking-[0.2em] text-dark-text-muted opacity-60">{t.calculationBasis}</label>
              <input 
                type="text"
                value={formData.calculationBasis}
                onChange={(e) => setFormData({ ...formData, calculationBasis: e.target.value })}
                className="bg-transparent text-white text-sm outline-none"
              />
            </div>

            {/* Row 8 */}
            <div className="bg-dark-surface p-4 flex flex-col gap-2 border-t border-dark-border">
              <label className="text-[10px] font-black uppercase tracking-[0.2em] text-dark-text-muted opacity-60">{t.budgetSource}</label>
              <input 
                type="text"
                value={formData.budgetSource}
                onChange={(e) => setFormData({ ...formData, budgetSource: e.target.value })}
                className="bg-transparent text-white text-sm outline-none"
              />
            </div>
            <div
              className="bg-dark-surface p-4 flex flex-col gap-2 border-t border-dark-border border-l border-dark-border cursor-pointer"
              onClick={openPaymentDatePicker}
            >
              <label className="text-[10px] font-black uppercase tracking-[0.2em] text-blue-400">{t.paymentDate} *</label>
              <input 
                ref={paymentDateInputRef}
                type="date"
                required
                value={formData.paymentDate}
                onChange={(e) => setFormData({ ...formData, paymentDate: e.target.value })}
                onClick={openPaymentDatePicker}
                onFocus={openPaymentDatePicker}
                className="w-full bg-dark-input/30 text-white font-mono outline-none border border-white/5 rounded px-2 py-1 cursor-pointer"
              />
            </div>

            {/* Row 9 - Full Width */}
            <div className="bg-dark-surface p-4 flex flex-col gap-2 md:col-span-2 border-t border-dark-border">
              <label className="text-[10px] font-black uppercase tracking-[0.2em] text-dark-text-muted opacity-60">{t.costAttribution}</label>
              <input 
                type="text"
                value={formData.costAttribution}
                onChange={(e) => setFormData({ ...formData, costAttribution: e.target.value })}
                className="bg-transparent text-white text-sm outline-none w-full"
              />
            </div>

            {/* Row 11 - Full Width (Remarks) */}
            <div className="bg-dark-surface p-4 flex flex-col gap-2 md:col-span-2 border-t border-dark-border">
              <label className="text-[10px] font-black uppercase tracking-[0.2em] text-dark-text-muted opacity-60">{t.remarks}</label>
              <textarea 
                value={formData.remarks}
                onChange={(e) => setFormData({ ...formData, remarks: e.target.value })}
                className="bg-dark-input/50 border border-white/5 rounded-lg p-3 text-white text-sm focus:border-blue-500/50 outline-none min-h-[60px] resize-none"
              />
            </div>
          </div>

          <div className="flex items-center gap-6 pt-4">
            <button 
              type="submit"
              disabled={loading}
              className="flex-1 btn-primary py-5 shadow-blue-600/40 text-xs uppercase tracking-[0.3em] font-black disabled:opacity-50 relative overflow-hidden group"
            >
              <div className="absolute inset-0 bg-white/10 translate-y-full group-hover:translate-y-0 transition-transform duration-300" />
              <span className="relative z-10">
                {loading ? 'Processing...' : (isEditingResubmit ? (lang === 'fr' ? 'Resoumettre' : '重新提交') : t.submit)}
              </span>
            </button>
            <button 
              type="button"
              onClick={onClose}
              className="apple-secondary-btn px-10 py-5 bg-dark-input text-dark-text-muted font-bold rounded-xl border border-white/5 hover:bg-dark-surface hover:text-white transition-all text-xs uppercase tracking-[0.2em]"
            >
              {lang === 'fr' ? 'Annuler' : '取消'}
            </button>
          </div>
        </form>
      </motion.div>
    </motion.div>
  );
}

interface ExpenseCardProps {
  expense: ExpenseRequest;
  lang: Language;
  isAdmin?: boolean;
  adminUser?: User;
  isEmployee?: boolean;
  onEditResubmit?: (expense: ExpenseRequest) => void;
}

const ExpenseCard: React.FC<ExpenseCardProps> = ({ expense, lang, isAdmin, adminUser, isEmployee, onEditResubmit }) => {
  const [expanded, setExpanded] = useState(false);
  const t = TRANSLATIONS[lang];

  const handleAction = async (newStatus: ExpenseStatus) => {
    if (!expense.id || !adminUser) return;
    try {
      await updateDoc(doc(db, 'expenses', expense.id), {
        status: newStatus,
        reviewedBy: adminUser.uid,
        reviewedByEmail: adminUser.email,
        reviewedByName: adminUser.fullName,
        reviewedAt: serverTimestamp()
      });
    } catch (err) {
      console.error(err);
    }
  };

  const statusClasses = () => {
    switch (expense.status) {
      case 'approved': return 'border-emerald-500/20 bg-emerald-500/5 hover:bg-emerald-500/10 text-emerald-200';
      case 'rejected': return 'border-rose-500/20 bg-rose-500/5 hover:bg-rose-500/10 text-rose-200';
      default: return 'border-white/10 bg-dark-surface hover:bg-[#232326] text-dark-text';
    }
  };

  return (
    <motion.div 
      layout
      whileHover={{ scale: 1.01 }}
      className={`apple-review-card glass-card overflow-hidden transition-all duration-300 relative group ${statusClasses()}`}
    >
      <div 
        className="apple-review-card-header p-6 flex items-center justify-between cursor-pointer"
        onClick={() => setExpanded(!expanded)}
      >
        <div className="flex items-center gap-6">
          <div className={`w-11 h-11 rounded-full border flex items-center justify-center transition-all duration-300 ${
            expense.status === 'approved' ? 'bg-emerald-500/15 border-emerald-400/35' : 
            expense.status === 'rejected' ? 'bg-rose-500/15 border-rose-400/35' : 'bg-blue-500/15 border-blue-400/35'
          }`}>
            {expense.status === 'approved' ? <CheckCircle2 className="w-5 h-5 text-emerald-200" /> : 
             expense.status === 'rejected' ? <XCircle className="w-5 h-5 text-rose-200" /> : 
             <Clock className="w-5 h-5 text-blue-200" />}
          </div>
          <div>
            <div className="flex items-center gap-3 mb-1.5">
              <span className="text-[11px] font-semibold font-mono bg-white/5 px-2.5 py-1 rounded-full text-dark-text-muted">REF-{expense.id?.slice(-6).toUpperCase()}</span>
              {expense.category && (
                <span className="text-[11px] font-medium bg-blue-500/10 text-blue-300 px-2.5 py-1 rounded-full border border-blue-500/20">
                  {t.categories[expense.category as keyof typeof t.categories] || expense.category}
                </span>
              )}
              <p className="font-semibold text-white text-base tracking-tight">{expense.employeeFullName}</p>
            </div>
            <div className="flex items-center gap-4 text-sm text-dark-text-muted group-hover:text-dark-text transition-colors">
              <span className="inline-flex items-center gap-1.5 font-semibold">
                <CalendarDays className="w-3.5 h-3.5 text-blue-300/70" />
                {expense.date}
              </span>
              <p className="truncate max-w-[120px] md:max-w-md">{expense.goal}</p>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-10">
          <div className="text-right hidden sm:block">
            <p className="font-mono font-semibold text-2xl text-white tracking-tight">{expense.amountCFA?.toLocaleString()} <span className="text-[11px] text-blue-300 ml-1">XOF</span></p>
            <p className="text-xs font-medium text-blue-300/70">${expense.amountUSD} USD</p>
          </div>
          <div className="p-3 rounded-full bg-white/5 group-hover:bg-white/10 transition-colors">
            <motion.div animate={{ rotate: expanded ? 180 : 0 }}>
              <ChevronDown className="w-6 h-6 text-dark-text-muted" />
            </motion.div>
          </div>
        </div>
      </div>

      <AnimatePresence>
        {expanded && (
          <motion.div 
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            className="apple-review-card-body border-t border-white/5 bg-black/40"
          >
            <div className="p-8 space-y-8">
              <div className="apple-review-strip grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6 bg-white/5 p-6 rounded-2xl border border-white/5">
                <div className="space-y-1">
                  <h4 className="text-[9px] font-black uppercase tracking-[0.15em] text-blue-500/60">{t.branch}</h4>
                  <p className="text-sm font-bold text-white">{expense.branch}</p>
                </div>
                <div className="space-y-1">
                  <h4 className="text-[9px] font-black uppercase tracking-[0.15em] text-blue-500/60">{t.employeeId}</h4>
                  <p className="text-sm font-bold text-white">{expense.employeeId}</p>
                </div>
                <div className="space-y-1">
                  <h4 className="text-[9px] font-black uppercase tracking-[0.15em] text-blue-500/60">{t.fullName}</h4>
                  <p className="text-sm font-bold text-white">{expense.employeeFullName}</p>
                </div>
                <div className="space-y-1">
                  <h4 className="text-[9px] font-black uppercase tracking-[0.15em] text-blue-500/60">{t.date}</h4>
                  <p className="text-sm font-bold text-white font-mono">{expense.date}</p>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-10">
                <div className="space-y-2">
                  <h4 className="text-[10px] font-black uppercase tracking-[0.2em] text-blue-500 mb-3">{t.amountCFA}</h4>
                  <p className="text-3xl font-mono font-black text-white">{expense.amountCFA?.toLocaleString()} <span className="text-xs opacity-50">XOF</span></p>
                </div>
                <div className="space-y-2">
                  <h4 className="text-[10px] font-black uppercase tracking-[0.2em] text-blue-500 mb-3">{t.amountUSD}</h4>
                  <p className="text-3xl font-mono font-black text-white">${expense.amountUSD}</p>
                </div>
                <div className="space-y-2">
                  <h4 className="text-[10px] font-black uppercase tracking-[0.2em] text-blue-500 mb-3">{t.paymentDate}</h4>
                  <p className="text-xl font-black text-white tracking-tight">{expense.paymentDate}</p>
                </div>
              </div>

              {expense.category && (
                <div className="space-y-4">
                  <h4 className="text-[10px] font-black uppercase tracking-[0.2em] text-dark-text-muted">{t.category}</h4>
                  <div className="inline-flex items-center gap-3 bg-blue-500/5 border border-blue-500/10 px-6 py-3 rounded-xl">
                    <div className="w-2 h-2 bg-blue-500 rounded-full shadow-[0_0_8px_rgba(59,130,246,0.6)]" />
                    <span className="text-white font-bold text-sm tracking-tight">
                      {t.categories[expense.category as keyof typeof t.categories] || expense.category}
                    </span>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
                <div className="space-y-4">
                  <h4 className="text-[10px] font-black uppercase tracking-[0.2em] text-dark-text-muted">{t.background}</h4>
                  <div className="bg-dark-input/50 border border-white/5 p-6 rounded-2xl text-dark-text text-sm leading-relaxed shadow-inner">
                    {expense.background}
                  </div>
                </div>
                <div className="space-y-4">
                  <h4 className="text-[10px] font-black uppercase tracking-[0.2em] text-dark-text-muted">{t.goal}</h4>
                  <div className="bg-dark-input/50 border border-white/5 p-6 rounded-2xl text-dark-text text-sm leading-relaxed shadow-inner">
                    {expense.goal}
                  </div>
                </div>
              </div>

              {expense.supplementary && (
                <div className="space-y-4">
                  <h4 className="text-[10px] font-black uppercase tracking-[0.2em] text-dark-text-muted">{t.supplementary}</h4>
                  <div className="bg-dark-input/30 border border-white/5 p-4 rounded-xl text-dark-text-muted text-sm italic">
                    {expense.supplementary}
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
                {expense.amountRMB && (
                  <div className="space-y-1">
                    <h4 className="text-[9px] font-black uppercase tracking-[0.15em] text-dark-text-muted">{t.amountRMB}</h4>
                    <p className="text-sm font-bold text-white font-mono">¥{expense.amountRMB}</p>
                  </div>
                )}
                {expense.calculationBasis && (
                  <div className="space-y-1">
                    <h4 className="text-[9px] font-black uppercase tracking-[0.15em] text-dark-text-muted">{t.calculationBasis}</h4>
                    <p className="text-sm font-bold text-white">{expense.calculationBasis}</p>
                  </div>
                )}
                {expense.budgetSource && (
                  <div className="space-y-1">
                    <h4 className="text-[9px] font-black uppercase tracking-[0.15em] text-dark-text-muted">{t.budgetSource}</h4>
                    <p className="text-sm font-bold text-white">{expense.budgetSource}</p>
                  </div>
                )}
                {expense.costAttribution && (
                  <div className="space-y-1">
                    <h4 className="text-[9px] font-black uppercase tracking-[0.15em] text-dark-text-muted">{t.costAttribution}</h4>
                    <p className="text-sm font-bold text-white">{expense.costAttribution}</p>
                  </div>
                )}
              </div>

              {expense.remarks && (
                <div className="space-y-4">
                  <h4 className="text-[10px] font-black uppercase tracking-[0.2em] text-dark-text-muted">{t.remarks}</h4>
                  <p className="text-sm font-medium italic text-dark-text-muted/80 pl-4 border-l-2 border-white/10 py-1">"{expense.remarks}"</p>
                </div>
              )}

              {isAdmin && expense.status === 'pending' && (
                <div className="flex flex-col sm:flex-row gap-4 pt-6">
                  <motion.button 
                    whileHover={{ scale: 1.02 }}
                    whileTap={{ scale: 0.98 }}
                    onClick={() => handleAction('approved')}
                    className="apple-review-action flex-1 py-4 bg-blue-600 text-white font-semibold rounded-2xl transition-all flex items-center justify-center gap-3 text-sm"
                  >
                    <CheckCircle2 className="w-5 h-5" />
                    {t.approve}
                  </motion.button>
                  <motion.button 
                    whileHover={{ scale: 1.02 }}
                    whileTap={{ scale: 0.98 }}
                    onClick={() => handleAction('rejected')}
                    className="apple-review-action apple-review-action-reject flex-1 py-4 text-white font-semibold rounded-2xl transition-all flex items-center justify-center gap-3 text-sm"
                  >
                    <XCircle className="w-5 h-5" />
                    {t.reject}
                  </motion.button>
                </div>
              )}

              {isEmployee && expense.status !== 'pending' && (
                <div className={`apple-review-result mt-4 p-8 rounded-2xl flex flex-col md:flex-row items-center justify-between gap-6 border ${
                  expense.status === 'approved' ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-400 shadow-emerald-500/10' : 'bg-rose-500/10 border-rose-500/30 text-rose-400 shadow-rose-500/10'
                }`}>
                  <div className="flex items-center gap-6">
                    <div className={`p-4 rounded-2xl ${expense.status === 'approved' ? 'bg-emerald-500' : 'bg-rose-50'}`}>
                      {expense.status === 'approved' ? <CheckCircle2 className="w-8 h-8 text-white" /> : <XCircle className="w-8 h-8 text-rose-600" />}
                    </div>
                    <div className="text-center md:text-left">
                      <div className="font-black uppercase text-sm tracking-[0.2em] mb-1">
                        {expense.status === 'approved' ? 'Transaction Approved' : 'Transaction Refused'}
                      </div>
                      <div className="text-[10px] font-bold opacity-60 uppercase tracking-widest">
                        {expense.status === 'approved' ? 'Funds allocated to account' : 'Policy verification failed'}
                      </div>
                    </div>
                  </div>
                  <div className="text-xs font-mono font-black opacity-40 select-all p-2 bg-black/20 rounded border border-white/5">
                    ID_TOKEN_{expense.id?.slice(0, 12).toUpperCase()}
                  </div>
                </div>
              )}

              {isAdmin && expense.status !== 'pending' && (
                <div className="mt-4 grid gap-3 rounded-2xl border border-white/10 bg-white/[0.03] p-5">
                  <div className="text-[10px] font-black uppercase tracking-[0.2em] text-blue-300">
                    {lang === 'fr' ? 'Audit traité par' : '审核处理人'}
                  </div>
                  <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 text-sm font-semibold text-white">
                    <span>{expense.reviewedByName || expense.reviewedByEmail || '-'}</span>
                    <span className="text-dark-text-muted">{formatReviewedAt(expense.reviewedAt, lang) || '-'}</span>
                  </div>
                </div>
              )}

              {isEmployee && expense.status === 'rejected' && onEditResubmit && (
                <div className="pt-5">
                  <motion.button
                    whileHover={{ scale: 1.01 }}
                    whileTap={{ scale: 0.99 }}
                    onClick={() => onEditResubmit(expense)}
                    className="w-full py-4 rounded-2xl border border-blue-400/35 bg-blue-600/20 text-blue-100 font-semibold transition-all hover:bg-blue-600/35 flex items-center justify-center gap-3"
                  >
                    <Pencil className="w-4 h-4" />
                    {lang === 'fr' ? 'Modifier et resoumettre' : '编辑并重新提交'}
                  </motion.button>
                </div>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.div>
  );
}
