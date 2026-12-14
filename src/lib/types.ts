export type Email = {
  id: string;
  subject: string;
  fromName: string;
  fromAddress: string;
  receivedAt: string;
  isRead: boolean;
  bodyText: string;
  preview: string;
  outlookLink?: string;
};

export type Priority = 'High' | 'Medium' | 'Low';

export type Suggestion = {
  summary: string;
  priority: Priority;
  replyNeeded: boolean;
  suggestedReply: string;
  keyPoints: string[];
  risks: string[];
};
