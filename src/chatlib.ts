// What the rest of the app needs from Chat (the menu's unread badge, a message in one line): kept apart so the Chat page
// itself loads only when it is opened (2026-12 audit: it was part of every first download).
export const READ_KEY = 'rxpos-chat-read';
export const HIDDEN_KEY = 'rxpos-chat-hidden'; // "Delete for me": only this device stops showing it
export const getRead = () => { try { return JSON.parse(localStorage.getItem(READ_KEY) as string) || {}; } catch { return {}; } };
export const getHidden = () => { try { return new Set<any>(JSON.parse(localStorage.getItem(HIDDEN_KEY) as string) || []); } catch { return new Set<any>(); } };
export const dmId = (a: any, b: any) => 'dm:' + [a, b].sort().join(':');
export const REACTIONS = ['👍', '❤️', '😂', '😮', '🙏', '✅'];
export const EDIT_HOURS = 24, UNSEND_HOURS = 48;
export const age = (m: any) => (Date.now() - new Date(m.date).getTime()) / 3600e3;
export const callText = (c: any) => (c.status === 'done' ? `Voice call · ${Math.floor(c.secs / 60)}:${String(c.secs % 60).padStart(2, '0')}` : c.status === 'declined' || c.status === 'busy' ? 'Call not answered' : c.status === 'failed' ? 'Voice call could not connect' : 'Missed voice call');

/** One line about a message, for pop-ups, replies and the pinned bar */
export function messagePreview(m: any) {
  if (!m) return '';
  if (m.deleted) return 'This message was deleted';
  if (m.call) return '📞 ' + callText(m.call);
  if (m.attachment) return (m.attachment.voice ? '🎤 Voice note' : /^image\//.test(m.attachment.type) ? '📷 Photo' : '📎 ' + m.attachment.name) + (m.text && m.text !== 'Voice note' ? ': ' + m.text : '');
  return String(m.text || '');
}

/** Unread team messages for the menu badge */
export function unreadCount(db: any, user: any) {
  if (!user) return 0;
  const read = getRead();
  return db.messages.filter((m: any) => m.fromId !== user.id && !m.deleted && (m.conv === 'team' || (m.conv.startsWith('dm:') && m.conv.includes(user.id))) && m.date > (read[m.conv] || '')).length;
}
