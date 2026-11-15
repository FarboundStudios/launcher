import { randomUUID } from 'node:crypto';
import { createClient } from '../client/client.mjs';

let client, stopping = false;
// Ticket de connexion : demandé au launcher (processus parent) à chaque connexion, réponse { ticket } ou { error }.
const pendingTickets = new Map();
const requestTicket = () => new Promise((resolve, reject) => {
  const id = randomUUID();
  const timer = setTimeout(() => { pendingTickets.delete(id); reject(Object.assign(new Error('The launcher is not responding.'), { code: 'ticket_unavailable' })); }, 10000);
  pendingTickets.set(id, answer => {
    clearTimeout(timer); pendingTickets.delete(id);
    if (answer.error) reject(Object.assign(new Error(answer.error.message), { code: answer.error.code, details: answer.error.details }));
    else resolve(answer.ticket);
  });
  process.send({ type: 'ticket_request', id });
});
async function stop() {
  if (stopping) return;
  stopping = true;
  await client?.close();
  process.exit(0);
}
process.on('disconnect', () => stop().catch(() => process.exit(1)));
process.on('message', async message => {
  if (message?.type === 'ticket' && typeof message.id === 'string') { pendingTickets.get(message.id)?.(message); return; }
  if(message?.type==='map_ready'){client?.setMapReady(message.ready===true);return;}
  if (message?.type === 'close') { await stop(); return; }
  if (message?.type !== 'start' || client || stopping) return;
  try {
    client = await createClient({ ...message.config, ticketProvider: message.config.useTicket ? requestTicket : undefined });
    if (stopping) { await client.close(); return; }
    process.send?.({ type: 'ready', status: client.status });
    let sentAt = 0;
    client.events.on('status', status => {
      if (process.connected && Date.now() - sentAt >= 250) {
        sentAt = Date.now(); process.send({ type: 'status', status });
      }
    });
  } catch (error) {
    process.send?.({ type: 'failure', error: error.message, code: error.code });
    await stop();
  }
});
