import { useDialog } from '../hooks/useDialog';
import React, { useState, useEffect, useRef } from 'react';
import { savePendingMessage } from '../lib/pendingMessage';
import { trackEvent } from '../lib/analytics';
import { Listing, UserProfile, ConversationThread } from '../types/listing';
import { db, isGuestUser } from '../lib/db';
import { Send, X, ShieldAlert, Sparkles, AlertCircle } from 'lucide-react';
import { stripHtml, stripHtmlKeepLines } from '../lib/security';
import { findLink, linkBlockedMessage } from '../lib/linkGuard';
import { ScamWarning } from './ScamWarning';
import { ConversationSafetyActions, HeldMessageNote, MessagingBlockedNotice } from './ConversationSafety';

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

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm animate-fadeIn">
      <div ref={dialogRef} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="message-title" className="outline-none bg-white rounded-2xl max-w-lg w-full h-[600px] max-h-[92dvh] flex flex-col overflow-hidden shadow-2xl border border-slate-200">
        
        {/* Header */}
        <div className="px-6 py-3.5 border-b border-slate-100 flex items-center justify-between bg-slate-50">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-full bg-emerald-700 text-white font-bold flex items-center justify-center text-sm shadow-sm">
              {(listing.sellerName || 'H').charAt(0).toUpperCase()}
            </div>
            <div>
              <div id="message-title" className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <span>{listing.sellerName}</span>
                <span className="text-[13px] font-semibold text-emerald-800 bg-emerald-100 px-1.5 py-0.5 rounded">
                  Homeowner
                </span>
              </div>
              <div className="text-[13px] text-slate-500 truncate max-w-[220px]">
                {listing.neighborhood}, {listing.city}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1">
          {currentThread && !isGuest && (
            <ConversationSafetyActions
              conversationId={currentThread.id}
              otherUserId={listing.userId}
              otherName={listing.sellerName || 'the owner'}
              onDone={setInfo}
            />
          )}
          <button
            onClick={onClose}
            className="p-2 text-slate-500 hover:text-slate-600 rounded-lg min-h-[44px] min-w-[44px] flex items-center justify-center"
            aria-label="Close"
          >
            <X className="w-5 h-5" />
          </button>
          </div>
        </div>

        <ScamWarning />

        {/* Rate limit status alert if approaching limit */}
        {!currentThread && (
          <div className="px-4 py-2 bg-slate-100/80 border-b border-slate-200 text-[13px] text-slate-600 flex items-center justify-between">
            <span className="flex items-center gap-1.5">
              <ShieldAlert className="w-3.5 h-3.5 text-slate-500" />
              <span>Messages go directly to the homeowner. To prevent spam, new conversations are limited to 5 per hour (2 for accounts under a day old).</span>
            </span>
          </div>
        )}

        {info && (
          <div role="status" className="p-3 bg-emerald-50 border-b border-emerald-200 text-[13px] text-emerald-900">
            {info}
          </div>
        )}

        {rateLimitError && (
          <div className="p-3 bg-rose-50 border-b border-rose-200 text-[13px] text-rose-800 flex items-start gap-2">
            <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
            <p>{rateLimitError}</p>
          </div>
        )}

        {/* Messages Body */}
        <div className="flex-1 p-4 overflow-y-auto space-y-3 bg-slate-50/50">
          {(!currentThread || currentThread.messages.length === 0) ? (
            <div className="h-full flex flex-col items-center justify-center text-center p-6 text-slate-500 space-y-2">
              <div className="w-12 h-12 rounded-full bg-slate-100 flex items-center justify-center text-slate-500">
                <Sparkles className="w-6 h-6" />
              </div>
              <div className="text-sm font-semibold text-slate-700">Start a direct conversation</div>
              <p className="text-[13px] text-slate-500 max-w-xs">
                Ask about heating bills, recent upgrades, strata rules, or preferred possession dates directly.
              </p>
            </div>
          ) : (
            currentThread.messages.map((msg) => {
              const isMe = msg.senderId === activeUser.id;

              return (
                <div
                  key={msg.id}
                  className={`flex flex-col ${isMe ? 'items-end' : 'items-start'}`}
                >
                  <div className="text-[13px] text-slate-500 mb-1 px-1">
                    {msg.senderName} · {new Date(msg.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                  </div>
                  <div
                    className={`max-w-[80%] rounded-2xl px-4 py-2.5 text-sm leading-relaxed shadow-sm whitespace-pre-wrap break-words ${
                      isMe
                        ? 'bg-emerald-700 text-white rounded-br-none'
                        : 'bg-white text-slate-900 border border-slate-200 rounded-bl-none'
                    }`}
                  >
                    {msg.content}
                  </div>
                  {isMe && msg.held && <HeldMessageNote />}
                </div>
              );
            })
          )}
          <div ref={messagesEndRef} />
        </div>

        {/* Active Account Identity */}
        <div className="px-4 py-1.5 bg-slate-50 border-t border-slate-100 flex items-center justify-between text-[13px] text-slate-500">
          <span className="flex items-center gap-1.5 truncate">
            <span className="w-2 h-2 rounded-full bg-emerald-600 shrink-0"></span>
            {isGuest ? (
              <span>Write your message, then create a free account (or sign in) to send it. Your message is kept.</span>
            ) : (
              <span>Sending as: <strong className="text-slate-800">{activeUser.name}</strong> ({activeUser.email || 'your account'})</span>
            )}
          </span>
          <span className="text-[13px] text-slate-500 shrink-0">Direct to owner</span>
        </div>

        {/* Input Footer */}
        {suspended || blockedOwner ? (
          <MessagingBlockedNotice kind={suspended ? 'suspended' : 'blocked'} otherName={listing.sellerName} />
        ) : (
        <>
        {linkFound && (
          <p role="alert" className="px-4 pt-2 bg-white border-t border-slate-200 text-[13px] text-rose-700">
            Links can’t be sent in messages, for everyone’s safety. Please remove “{linkFound}”.
          </p>
        )}
        <form onSubmit={handleSend} className={`p-3 bg-white flex items-center gap-2 ${linkFound ? '' : 'border-t border-slate-200'}`}>
          <input
            type="text"
            placeholder={`Message ${listing.sellerName}...`}
            value={inputText}
            onChange={(e) => setInputText(e.target.value)}
            className="flex-1 px-4 py-2.5 bg-slate-100 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-emerald-700 focus:bg-white transition-all min-h-[44px]"
          />
          <button
            type="submit"
            disabled={!inputText.trim() || sending || !!linkFound}
            className="w-11 h-11 rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:opacity-40 text-white flex items-center justify-center transition-all cursor-pointer shrink-0"
            aria-label="Send message"
          >
            <Send className="w-4 h-4" />
          </button>
        </form>
        </>
        )}
      </div>
    </div>
  );
};
