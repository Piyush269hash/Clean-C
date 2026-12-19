import { prisma } from '../lib/prisma';
import { logger } from '../lib/logger';

export interface NotifyInput {
  userId: string;
  title: string;
  message: string;
  type: string;
  relatedOrderId?: string;
  channels?: Array<'IN_APP' | 'SMS' | 'EMAIL' | 'WHATSAPP'>;
}

export async function sendNotification(input: NotifyInput) {
  const channels = input.channels ?? ['IN_APP'];
  const created = [];

  for (const channel of channels) {
    const record = await prisma.notification.create({
      data: {
        userId: input.userId,
        channel,
        title: input.title,
        message: input.message,
        type: input.type,
        relatedOrderId: input.relatedOrderId ?? null,
        deliveryStatus: channel === 'IN_APP' ? 'SENT' : 'DEFERRED_ADAPTER',
      },
    });
    created.push(record);

    if (channel !== 'IN_APP') {
      logger.info('External notification adapter queued (dev stub)', {
        channel,
        type: input.type,
        relatedOrderId: input.relatedOrderId,
      });
    }
  }

  return created;
}
