/**
 * Payments — Stripe Checkout when STRIPE_SECRET_KEY is set, otherwise a
 * built-in demo processor (test cards only) so every flow can be exercised.
 */
const Stripe = require('stripe');

let stripe = null;
function client() {
  if (stripe === null) stripe = process.env.STRIPE_SECRET_KEY ? Stripe(process.env.STRIPE_SECRET_KEY) : false;
  return stripe;
}
const stripeConfigured = () => Boolean(process.env.STRIPE_SECRET_KEY);
const appUrl = () => (process.env.APP_URL || 'http://localhost:3000').replace(/\/$/, '');

async function createCheckout(order, items) {
  const s = client();
  if (!s) return { provider: 'demo', url: `/checkout/pay/${order.number}` };
  const line_items = items.map((i) => ({
    quantity: i.qty,
    price_data: { currency: 'usd', unit_amount: Math.round(Number(i.unit_price) * 100), product_data: { name: i.name.slice(0, 250) } },
  }));
  if (Number(order.tax) > 0) {
    line_items.push({ quantity: 1, price_data: { currency: 'usd', unit_amount: Math.round(Number(order.tax) * 100), product_data: { name: 'Sales tax' } } });
  }
  const session = await s.checkout.sessions.create({
    mode: 'payment',
    customer_email: order.email || undefined,
    line_items,
    metadata: { order_id: String(order.id), order_number: order.number },
    success_url: `${appUrl()}/checkout/complete/${order.number}?session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${appUrl()}/checkout/pay/${order.number}?cancelled=1`,
  });
  return { provider: 'stripe', url: session.url, ref: session.id };
}

async function retrieveSession(id) {
  const s = client();
  if (!s) return null;
  const session = await s.checkout.sessions.retrieve(id, { expand: ['payment_intent.payment_method'] });
  const pm = session.payment_intent && session.payment_intent.payment_method;
  const label = pm && pm.card ? `${pm.card.brand.toUpperCase()} •••• ${pm.card.last4}` : 'Card';
  return {
    paid: session.payment_status === 'paid',
    orderId: Number(session.metadata.order_id),
    ref: typeof session.payment_intent === 'object' ? session.payment_intent.id : session.payment_intent,
    label,
  };
}

function constructWebhook(rawBody, sig) {
  const s = client();
  return s.webhooks.constructEvent(rawBody, sig, process.env.STRIPE_WEBHOOK_SECRET);
}

async function refund(payment, amount) {
  if (payment.provider === 'stripe' && client()) {
    const r = await client().refunds.create({ payment_intent: payment.provider_ref, amount: Math.round(amount * 100) });
    return { ref: r.id, status: r.status === 'succeeded' || r.status === 'pending' ? 'succeeded' : 'failed' };
  }
  return { ref: `demo_re_${Date.now()}`, status: 'succeeded' };
}

/** Demo processor: accepts the standard test card, declines 4000 0000 0000 0002. */
function demoCharge(cardNumber) {
  const n = String(cardNumber || '').replace(/\D/g, '');
  if (n.length < 13) return { ok: false, error: 'Please enter a valid card number.' };
  if (n === '4000000000000002') return { ok: false, error: 'Your card was declined. Please try another card.' };
  const brand = n.startsWith('4') ? 'VISA' : n.startsWith('5') ? 'MASTERCARD' : n.startsWith('3') ? 'AMEX' : n.startsWith('6') ? 'DISCOVER' : 'CARD';
  return { ok: true, ref: `demo_pi_${Date.now()}`, label: `${brand} •••• ${n.slice(-4)}` };
}

module.exports = { stripeConfigured, createCheckout, retrieveSession, constructWebhook, refund, demoCharge };
