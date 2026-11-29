import { describe, expect, it } from 'vitest';
import { acceptsCommentChange } from '../supabase/functions/_shared/meta-webhook';
import {
  replayStoredOperation,
  socialMessagePath,
} from '../supabase/functions/_shared/send-operations';
import { findWhatsAppPhoneNumber } from '../supabase/functions/_shared/whatsapp';

describe('Meta comment webhook filtering', () => {
  it('accepts only actual, non-removed feed comments', () => {
    expect(acceptsCommentChange('feed', { item: 'comment', verb: 'add' })).toBe(true);
    expect(acceptsCommentChange('feed', { item: 'reaction', verb: 'add' })).toBe(false);
    expect(acceptsCommentChange('feed', { item: 'comment', verb: 'remove' })).toBe(false);
    expect(acceptsCommentChange('feed', { item: 'post', verb: 'edited' })).toBe(false);
  });

  it('continues accepting Instagram comment changes', () => {
    expect(acceptsCommentChange('comments', {})).toBe(true);
    expect(acceptsCommentChange('comments', { verb: 'remove' })).toBe(false);
  });
});

describe('send operation replay', () => {
  it('returns a stored status and result for the same conversation', () => {
    expect(
      replayStoredOperation('operation-1', 'conversation-1', {
        conversation_id: 'conversation-1',
        status: 'sent',
        result: { id: 'message-1' },
      }),
    ).toEqual({
      operationId: 'operation-1',
      status: 'sent',
      result: { id: 'message-1' },
    });
  });

  describe('Meta message endpoints', () => {
    it('uses the linked Page endpoint for Instagram messages and attachments', () => {
      expect(socialMessagePath('instagram', 'message', 'ig-user-1', 'page-1', 'thread-1')).toBe(
        'page-1/messages',
      );
    });

    it('keeps Facebook messages and social comment replies on their existing endpoints', () => {
      expect(socialMessagePath('facebook', 'message', 'page-1', undefined, 'thread-1')).toBe(
        'page-1/messages',
      );
      expect(socialMessagePath('instagram', 'comment', 'ig-user-1', 'page-1', 'comment-1')).toBe(
        'comment-1/replies',
      );
    });
  });

  describe('WhatsApp business account verification', () => {
    it('accepts only a phone listed by the requested WABA', () => {
      const phones = [
        { id: 'phone-1', verified_name: 'OmniConnect Test' },
        { id: 'phone-2', verified_name: 'Other number' },
      ];
      expect(findWhatsAppPhoneNumber(phones, 'phone-1')).toEqual(phones[0]);
      expect(findWhatsAppPhoneNumber(phones, 'not-listed')).toBeNull();
      expect(() => findWhatsAppPhoneNumber({}, 'phone-1')).toThrow('invalid WhatsApp phone list');
    });
  });

  it('does not replay an operation against a different conversation', () => {
    expect(() =>
      replayStoredOperation('operation-1', 'conversation-2', {
        conversation_id: 'conversation-1',
        status: 'sent',
        result: { id: 'message-1' },
      }),
    ).toThrow('Operation ID belongs to another conversation');
  });
});
