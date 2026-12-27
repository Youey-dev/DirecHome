import { useDialog } from '../hooks/useDialog';
import React, { useState, useEffect, useRef } from 'react';
import { savePendingMessage } from '../lib/pendingMessage';
import { trackEvent } from '../lib/analytics';
import { Listing, UserProfile, ConversationThread } from '../types/listing';
import { db, isGuestUser } from '../lib/db';
import { AlertCircle, House, X } from 'lucide-react';
import { formatCAD } from '../lib/commissionCalc';
import { stripHtmlKeepLines } from '../lib/security';
import { findLink, linkBlockedMessage } from '../lib/linkGuard';
import { ScamNote } from './ScamWarning';
import { ConversationSafetyActions, HeldMessageNote, MessagingBlockedNotice } from './ConversationSafety';

/** Tap to start a message with one of these. */
const STARTERS = ['Is it still available?', 'Can I see it this weekend?', 'Why are you selling?', 'What are the monthly bills like?'];

interface MessageModalProps {
  listing: Listing;
  activeUser: UserProfile;
  isOpen: boolean;
  onClose: () => void;
  /** Visitors without an account: called after their message is saved, to open sign-up. */
  onRequireAuth?: () => void;
}

export const MessageModal: React.FC<MessageModalProps> = ({
  listing,
  activeUser,
  isOpen,
  onClose,
  onRequireAuth
}) => {
  const isGuest = isGuestUser(activeUser);
  const [inputText, setInputText] = useState('');
  const [threads, setThreads] = useState<ConversationThread[]>([]);
  const [rateLimitError, setRateLimitError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [info, setInfo] = useState<string | null>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (!isOpen) return;
    const unsub = db.subscribe(() => setThreads(db.getThreads()));
    setThreads(db.getThreads());
    void db.refresh();
    return unsub;
  }, [isOpen]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [threads]);

  const currentThread = threads.find((t) => t.listingId === listing.id && t.buyerId === activeUser.id);

  // Mark the homeowner's replies as read once the buyer opens the conversation
  useEffect(() => {
    if (isOpen && currentThread && currentThread.unreadCount > 0) void db.markThreadRead(currentThread.id);
  }, [isOpen, currentThread?.id, currentThread?.unreadCount]);

  const dialogRef = useDialog<HTMLDivElement>(isOpen, onClose);

  // IMPORTANT: every hook must run before this line, otherwise React crashes when the window opens
  if (!isOpen) return null;

  // Anti-scam: links can't be sent (the server refuses them too)
  const linkFound = findLink(inputText);
  const suspended = !isGuest && db.isMessagingSuspended();
  const blockedOwner = !isGuest && db.isBlocked(listing.userId);

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanText = stripHtmlKeepLines(inputText);
    if (!cleanText || sending) return;
    if (linkFound) {
      setRateLimitError(linkBlockedMessage(linkFound));
      return;
    }

    // No account yet: keep the message on this device and send it after sign-up
    if (isGuest) {
      savePendingMessage(listing.id, cleanText);
      trackEvent('signup_prompt', { from: 'message' });
      onClose();
      onRequireAuth?.();
      return;
    }

    setSending(true);
    setRateLimitError(null);
    try {
      // Spam limits (5 new conversations per hour) are enforced by the server.
      await db.sendMessageToSeller(listing, cleanText);
      trackEvent('send_message', { first: !currentThread });
      setInputText('');
    } catch (err: any) {
      setRateLimitError(err.message || 'Your message could not be sent. Please try again.');
    } finally {
      setSending(false);
    }
  };

  const owner = listing.ownerFirstName;
  const messages = currentThread?.messages ?? [];
  const started = messages.length > 0;
  const addQuestion = (q: string) => {
    setInputText((t) => (t.includes(q) ? t : t.trim() ? `${t.trim()} ${q}` : `Hi${owner ? ` ${owner}` : ''}, ${q.charAt(0).toLowerCase()}${q.slice(1)}`));
    inputRef.current?.focus();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center sm:p-4 bg-slate-900/60 animate-fadeIn">
      <div
        ref={dialogRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby="message-title"
        className={`outline-none bg-white rounded-t-2xl sm:rounded-2xl max-w-lg w-full max-h-[94dvh] flex flex-col overflow-hidden ${started ? 'h-[640px]' : ''}`}
      >
        {/* Who and what this is about */}
        <div className="px-5 py-3.5 flex items-center gap-3 border-b border-hairline">
          <div aria-hidden="true" className="w-12 h-12 shrink-0 rounded-full bg-fern text-emerald-700 om-sign text-[24px] flex items-center justify-center">
            {owner ? owner.charAt(0).toUpperCase() : <House className="w-5 h-5" />}
          </div>
          <div className="flex-1 min-w-0">
            <h2 id="message-title" className="text-[18px] font-semibold leading-tight text-slate-900">
              {owner ? `Message ${owner}, the owner` : 'Message the owner'}
            </h2>
            <div className="text-[15px] text-slate-600 truncate">
              {formatCAD(listing.price)} · {listing.neighborhood}, {listing.city}
            </div>
          </div>
          <button
            onClick={onClose}
            className="-mr-2 w-11 h-11 shrink-0 text-slate-600 hover:text-slate-900 rounded-full flex items-center justify-center cursor-pointer"
            aria-label="Close"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        {/* Their own row: beside the name they squeeze it onto four lines on a phone */}
        {currentThread && !isGuest && (
          <div className="px-5 py-1.5 flex justify-end border-b border-hairline">
            <ConversationSafetyActions
              conversationId={currentThread.id}
              otherUserId={listing.userId}
              otherName={owner || 'the owner'}
              onDone={setInfo}
            />
          </div>
        )}

        {started && (
          <div className="px-4 pt-3">
            <ScamNote />
          </div>
        )}

        {info && (
          <div role="status" className="px-5 py-3 bg-emerald-50 border-b border-emerald-200 text-[14px] text-emerald-900">
            {info}
          </div>
        )}

        {rateLimitError && (
          <div role="alert" className="px-5 py-3 bg-rose-50 border-b border-rose-200 text-[14px] text-rose-800 flex items-start gap-2">
            <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" aria-hidden="true" />
            <p>{rateLimitError}</p>
          </div>
        )}

        {/* The conversation so far */}
        {started && (
          <div className="flex-1 p-4 overflow-y-auto space-y-3 bg-slate-50/50">
            {messages.map((msg) => {
              const isMe = msg.senderId === activeUser.id;
              return (
                <div key={msg.id} className={`flex flex-col ${isMe ? 'items-end' : 'items-start'}`}>
                  <div className="text-[13px] text-slate-500 mb-1 px-1">
                    {isMe ? 'You' : owner || msg.senderName} · {new Date(msg.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                  </div>
                  <div
                    className={`max-w-[80%] rounded-2xl px-4 py-2.5 text-[15px] leading-relaxed whitespace-pre-wrap break-words ${
                      isMe ? 'bg-emerald-700 text-white rounded-br-none' : 'bg-white text-slate-900 border border-slate-200 rounded-bl-none'
                    }`}
                  >
                    {msg.content}
                  </div>
                  {isMe && msg.held && <HeldMessageNote />}
                </div>
              );
            })}
            <div ref={messagesEndRef} />
          </div>
        )}

        {suspended || blockedOwner ? (
          <MessagingBlockedNotice kind={suspended ? 'suspended' : 'blocked'} otherName={owner || 'the owner'} />
        ) : (
          <form onSubmit={handleSend} className={`px-5 py-4 flex flex-col gap-3.5 ${started ? 'border-t border-hairline' : 'overflow-y-auto'}`}>
            {!started && listing.ownerLoves && (
              <figure className="rounded-xl bg-mist px-4 py-3">
                <figcaption className="text-[14px] font-semibold text-slate-900">What {owner || 'the owner'} loves about it</figcaption>
                <blockquote className="text-[17px] leading-snug text-slate-800 mt-0.5 break-words">“{listing.ownerLoves}”</blockquote>
              </figure>
            )}

            {!started && (
              <div role="group" aria-label="Questions to start with" className="flex flex-wrap gap-2">
                {STARTERS.map((q) => (
                  <button key={q} type="button" onClick={() => addQuestion(q)} className="om-chip !min-h-[40px] !px-3.5">
                    {q}
                  </button>
                ))}
              </div>
            )}

            <label className="flex flex-col">
              <span className="sr-only">Your message</span>
              <textarea
                ref={inputRef}
                rows={started ? 2 : 4}
                placeholder={started ? 'Write a reply' : 'Ask a question, or say when you’d like to visit'}
                value={inputText}
                onChange={(e) => setInputText(e.target.value)}
                className="w-full px-4 py-3 bg-white border-[1.5px] border-slate-900 rounded-xl text-[16px] leading-normal text-slate-900 placeholder:text-slate-500 resize-none"
              />
            </label>

            {linkFound && (
              <p role="alert" className="text-[14px] text-rose-700">
                Links can’t be sent in messages, for everyone’s safety. Please remove “{linkFound}”.
              </p>
            )}

            <button
              type="submit"
              disabled={!inputText.trim() || sending || !!linkFound}
              className="w-full om-btn om-btn-primary !min-h-[52px] !text-[17px] disabled:opacity-50 disabled:cursor-default"
            >
              {sending ? 'Sending…' : `Send to ${owner || 'the owner'}`}
            </button>

            {isGuest && (
              <p className="-mt-1.5 text-center text-[14px] text-slate-600">You’ll create a free account or sign in next. Your message is kept.</p>
            )}

            {!started && <ScamNote />}
          </form>
        )}
      </div>
    </div>
  );
};
