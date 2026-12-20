import { SESClient, SendEmailCommand } from '@aws-sdk/client-ses';

const ses = new SESClient({ region: process.env.SES_REGION || process.env.AWS_REGION || 'ap-south-1' });

interface NotificationArgs {
  recipientEmail: string;
  eventType:
    | 'donation_registered'
    | 'allocation_approved'
    | 'volunteer_assigned'
    | 'delivery_completed';
  subject: string;
  messageBody: string;
}

/**
 * Sends transactional email notifications through Amazon SES when configured.
 * Never fabricates success when SES_FROM_EMAIL is unset or unverified.
 */
export const handler = async (event: { arguments: NotificationArgs }) => {
  const fromEmail = process.env.SES_FROM_EMAIL?.trim();
  if (!fromEmail) {
    return {
      sent: false,
      configured: false,
      reason: 'SES_FROM_EMAIL is not configured. Verify a sender identity in Amazon SES and set SES_FROM_EMAIL.',
    };
  }

  const { recipientEmail, subject, messageBody } = event.arguments;
  if (!recipientEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipientEmail.trim())) {
    throw new Error('VALIDATION_ERROR: A valid recipient email address is required.');
  }

  const response = await ses.send(
    new SendEmailCommand({
      Source: fromEmail,
      Destination: { ToAddresses: [recipientEmail.trim()] },
      Message: {
        Subject: { Data: subject.slice(0, 160), Charset: 'UTF-8' },
        Body: {
          Text: { Data: messageBody.slice(0, 5000), Charset: 'UTF-8' },
        },
      },
    })
  );

  return {
    sent: true,
    configured: true,
    messageId: response.MessageId ?? null,
    reason: null,
  };
};
