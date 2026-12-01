const express = require('express');
const payments = require('../lib/payments');
const { markPaid } = require('../lib/orders');

const router = express.Router();

/** Stripe → POST /webhooks/stripe (configure in the Stripe dashboard, event: checkout.session.completed) */
router.post('/stripe', express.raw({ type: 'application/json' }), async (req, res) => {
  if (!payments.stripeConfigured()) return res.status(404).end();
  let event;
  try {
    event = payments.constructWebhook(req.body, req.get('stripe-signature'));
  } catch (e) {
    return res.status(400).send(`Webhook error: ${e.message}`);
  }
  try {
    if (event.type === 'checkout.session.completed') {
      const s = await payments.retrieveSession(event.data.object.id);
      if (s && s.paid && s.orderId) await markPaid(s.orderId, { provider: 'stripe', providerRef: s.ref, label: s.label });
    }
    res.json({ received: true });
  } catch (e) {
    console.error('[stripe webhook]', e);
    res.status(500).end();
  }
});

module.exports = router;
