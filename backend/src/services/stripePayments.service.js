/**
 * stripePayments.service.js
 *
 * Wraps the Stripe SDK for use with Stripe Connect.
 *
 * Architecture:
 *   - The platform's STRIPE_SECRET_KEY is used for ALL requests.
 *   - When acting on behalf of a connected agency account, pass
 *     `connectedAccountId` (e.g. "acct_1ABC...") and it will be threaded
 *     through as the `{ stripeAccount }` option.
 *   - Customer objects, PaymentMethods, and SetupIntents are created ON
 *     the connected account so payments go directly to the agency's bank.
 *   - Platform-level calls (creating Connect accounts, account links, etc.)
 *     do NOT pass stripeAccount.
 */

import Stripe from 'stripe';
import {quoteAgencyCardFee} from './medicalServiceFees.service.js';
import {stripeConfiguration} from '../utils/qaStripeConfiguration.js';
import {stripePaymentConfiguration} from './stripePaymentContext.service.js';
import { isPerfIsolationEnabled, perfSyntheticBlockedResult } from '../utils/perfIsolation.js';

// Express with Stripe Managed Risk requires this documented preview version.
// Keep it scoped to account creation; existing payment API calls retain theirs.
export const CONNECT_ACCOUNT_API_VERSION = '2026-10-28.preview';
export function stripeConnectStatus(account) {
  return account?.charges_enabled && account?.payouts_enabled ? 'active' : 'pending';
}

function getStripe(key = process.env.STRIPE_SECRET_KEY || '') {
  if (!key || key === 'sk_test_REPLACE_ME') {
    throw new Error('Stripe is not configured. Set STRIPE_SECRET_KEY in your .env file.');
  }
  return new Stripe(key, { apiVersion: '2024-06-20' });
}

export function isStripeConfigured(agencyId=null) {
  return stripeConfiguration(agencyId).allowed;
}

export function getStripePublishableKey(agencyId=null) {
  const config=stripeConfiguration(agencyId);
  if(config.testModeRequired&&!config.allowed)return null;
  const key = config.publishable;
  if (!key || key === 'pk_test_REPLACE_ME') return null;
  return key;
}

/** Build the Stripe request options object for a connected account (or empty for platform). */
function connectOpts(connectedAccountId) {
  return connectedAccountId ? { stripeAccount: connectedAccountId } : {};
}

async function paymentStripe(connectedAccountId=null,agencyId=null){
  if(String(connectedAccountId||'').startsWith('qa_simulator_')){
    const {qaSimulationGateway}=await import('./qaPaymentSimulator.service.js');
    return qaSimulationGateway(connectedAccountId);
  }
  if (isPerfIsolationEnabled()) {
    perfSyntheticBlockedResult('stripe_payments', connectedAccountId || `agency:${agencyId || 'platform'}`);
    throw Object.assign(new Error('PERF_ISOLATION_BLOCKED: Live Stripe calls are disabled in isolated perf mode'), { status: 503, code: 'PERF_ISOLATION_BLOCKED' });
  }
  const config=await stripePaymentConfiguration({connectedAccountId,agencyId});
  return getStripe(config.secret);
}

class StripePaymentsService {
  // ─────────────────────────────────────────────────────────────────────────
  // Connect account management (platform-level, no stripeAccount option)
  // ─────────────────────────────────────────────────────────────────────────

  /**
   * Create a Stripe Express connected account for an agency.
   * Called once during agency onboarding.
   */
  static async createConnectAccount({ email = null, businessName = null, businessUrl = null, businessType = null, metadata = {}, idempotencyKey = null } = {}) {
    const stripe = await paymentStripe(null,metadata?.agency_id);
    if (!email) throw new Error('An administrator email is required to start Stripe setup.');
    if (businessType && !['company','individual','non_profit','government_entity'].includes(businessType)) throw new Error('Invalid Stripe business type.');
    const account = await stripe.v2.core.accounts.create({
      contact_email: email,
      display_name: businessName || undefined,
      dashboard: 'express',
      identity: { country: 'US', ...(businessType ? { entity_type: businessType } : {}) },
      defaults: {
        currency: 'usd',
        ...(businessUrl ? { profile: { business_url: businessUrl } } : {}),
        responsibilities: { fees_collector: 'stripe', losses_collector: 'stripe' }
      },
      configuration: { merchant: { capabilities: { card_payments: { requested: true } } } },
      metadata,
      include: ['identity','configuration.merchant','requirements','defaults']
    }, { apiVersion: CONNECT_ACCOUNT_API_VERSION, ...(idempotencyKey ? { idempotencyKey } : {}) });
    // Accounts v2 IDs support this v1 view, used by existing status/payments code.
    return stripe.accounts.retrieve(account.id);
  }

  /**
   * Generate a Stripe-hosted onboarding URL.
   * The agency admin is redirected here to complete KYC and bank setup.
   */
  static async createAccountLink({ connectedAccountId, returnUrl, refreshUrl }) {
    const stripe = await paymentStripe(connectedAccountId);
    const link = await stripe.accountLinks.create({
      account: connectedAccountId,
      return_url: returnUrl,
      refresh_url: refreshUrl,
      type: 'account_onboarding'
    });
    return link;
  }

  /**
   * Retrieve a connected account's current status from Stripe.
   * `charges_enabled` being true means the account is fully onboarded.
   */
  static async retrieveConnectAccount(connectedAccountId) {
    const stripe = await paymentStripe(connectedAccountId);
    return stripe.accounts.retrieve(connectedAccountId);
  }

  /**
   * Generate a single-use login link so an agency admin can access their
   * Stripe Express dashboard without a separate Stripe login.
   */
  static async createLoginLink(connectedAccountId) {
    const stripe = await paymentStripe(connectedAccountId);
    return stripe.accounts.createLoginLink(connectedAccountId);
  }

  /**
   * Deauthorize / delete a connected account from the platform.
   * The agency's Stripe account itself is NOT deleted — only the connection.
   */
  static async disconnectConnectAccount(connectedAccountId) {
    const stripe = await paymentStripe(connectedAccountId);
    return stripe.accounts.del(connectedAccountId);
  }

  // ─────────────────────────────────────────────────────────────────────────
  // Customer management (scoped to connected account)
  // ─────────────────────────────────────────────────────────────────────────

  /**
   * Find or create a Stripe customer for a guardian within a connected account.
   * Customers are created ON the connected account so their cards and charges
   * stay within that agency's Stripe account.
   */
  static async ensureCustomer({ guardianUserId, agencyId, email = null, name = null, connectedAccountId = null }) {
    const customerKey = `guardian_${guardianUserId}_agency_${agencyId}`;
    return this.ensureAppCustomer({
      customerKey,
      email,
      name,
      connectedAccountId,
      metadata: {
        guardian_user_id: String(guardianUserId),
        agency_id: String(agencyId)
      }
    });
  }

  static async ensureAppCustomer({ customerKey, email = null, name = null, connectedAccountId = null, metadata = {} } = {}) {
    const stripe = await paymentStripe(connectedAccountId,metadata?.agency_id);
    const opts = connectOpts(connectedAccountId);
    const metaKey = String(customerKey || '').trim();
    if (!metaKey) throw new Error('customerKey is required');

    // Search by metadata to avoid duplicates (search is supported on connected accounts)
    try {
      const existing = await stripe.customers.search(
        { query: `metadata['app_key']:'${metaKey}'`, limit: 1 },
        opts
      );
      if (existing.data.length > 0) return existing.data[0];
    } catch {
      // customers.search may not be available on all connected account tiers — fall through to create
    }

    const customer = await stripe.customers.create(
      {
        email: email || undefined,
        name: name || undefined,
        metadata: {
          app_key: metaKey,
          ...metadata
        }
      },
      opts
    );

    return customer;
  }

  // ─────────────────────────────────────────────────────────────────────────
  // Payment method management (scoped to connected account)
  // ─────────────────────────────────────────────────────────────────────────

  /**
   * Attach a PaymentMethod (tokenized by Stripe.js on the frontend) to a
   * customer that lives on the connected account.
   */
  static async attachPaymentMethod({ customerId, paymentMethodId, connectedAccountId = null }) {
    const stripe = await paymentStripe(connectedAccountId);
    const opts = connectOpts(connectedAccountId);

    const pm = await stripe.paymentMethods.attach(
      paymentMethodId,
      { customer: customerId },
      opts
    );

    await stripe.customers.update(
      customerId,
      { invoice_settings: { default_payment_method: paymentMethodId } },
      opts
    );

    return pm;
  }

  /**
   * Retrieve a PaymentMethod (to get brand, last4, etc.).
   */
  static async getPaymentMethod(paymentMethodId, connectedAccountId = null) {
    const stripe = await paymentStripe(connectedAccountId);
    return stripe.paymentMethods.retrieve(paymentMethodId, {}, connectOpts(connectedAccountId));
  }

  // ─────────────────────────────────────────────────────────────────────────
  // SetupIntent (scoped to connected account)
  // ─────────────────────────────────────────────────────────────────────────

  /**
   * Create a SetupIntent on the connected account so the frontend can securely
   * collect card details via Stripe Elements without touching raw card numbers.
   *
   * The returned `client_secret` is scoped to the connected account; the
   * frontend must load Stripe with { stripeAccount: connectedAccountId }.
   */
  static async createSetupIntent({ customerId, connectedAccountId = null }) {
    const stripe = await paymentStripe(connectedAccountId);
    const intent = await stripe.setupIntents.create(
      {
        customer: customerId,
        payment_method_types: ['card'],
        usage: 'off_session'
      },
      connectOpts(connectedAccountId)
    );
    return intent;
  }

  static async retrieveSetupIntent(setupIntentId, connectedAccountId) {
    return (await paymentStripe(connectedAccountId)).setupIntents.retrieve(setupIntentId, {}, connectOpts(connectedAccountId));
  }

  // ─────────────────────────────────────────────────────────────────────────
  // Charging (scoped to connected account)
  // ─────────────────────────────────────────────────────────────────────────

  /**
   * Charge a saved payment method immediately (e.g. session copays).
   * Money flows directly to the connected agency's Stripe account.
   *
   * Pass `applicationFeeAmountCents` to deduct a platform fee — this only
   * applies when `connectedAccountId` is provided.
   */
  static async chargePaymentMethod({
    customerId,
    paymentMethodId,
    amountCents,
    currency = 'usd',
    description = null,
    metadata = {},
    connectedAccountId = null,
    applicationFeeAmountCents = 0,
    idempotencyKey = null
  }) {
    const stripe = await paymentStripe(connectedAccountId,metadata?.agency_id);
    const opts = { ...connectOpts(connectedAccountId), ...(idempotencyKey ? { idempotencyKey } : {}) };

    const intentParams = {
      amount: amountCents,
      currency,
      customer: customerId,
      payment_method: paymentMethodId,
      description: description || undefined,
      metadata,
      confirm: true,
      off_session: true
    };

    const feeQuote=stripe.qa_simulated?{feeCents:0,quoteId:null}:await quoteAgencyCardFee({agencyId:metadata.agency_id,connectedAccountId,amountCents:Number(intentParams.amount),currency:String(intentParams.currency).toLowerCase(),idempotencyKey});
    if(applicationFeeAmountCents>0&&feeQuote.feeCents>0)throw new Error('Two application fee policies cannot apply to the same payment');
    const applicationFee=feeQuote.feeCents||applicationFeeAmountCents;
    if(connectedAccountId&&applicationFee>0)intentParams.application_fee_amount=applicationFee;
    if(feeQuote.quoteId)intentParams.metadata={...metadata,agency_fee_quote_id:String(feeQuote.quoteId)};

    if(feeQuote.feeCents>0){delete intentParams.automatic_payment_methods;intentParams.payment_method_types=['card'];}
    return stripe.paymentIntents.create(intentParams, opts);
  }

  /**
   * Create an on-session PaymentIntent for Stripe Elements (confirmCardPayment).
   * Money flows to the connected agency account when connectedAccountId is set.
   */
  static async createPaymentIntent({
    amountCents,
    currency = 'usd',
    customerId = null,
    description = null,
    metadata = {},
    connectedAccountId = null,
    applicationFeeAmountCents = 0,
    idempotencyKey = null
  }) {
    const stripe = await paymentStripe(connectedAccountId,metadata?.agency_id);
    const opts = { ...connectOpts(connectedAccountId), ...(idempotencyKey ? { idempotencyKey } : {}) };
    const amount = Math.max(0, Math.round(Number(amountCents || 0)));
    if (amount < 1) throw new Error('amountCents must be at least 1');

    const intentParams = {
      amount,
      currency: String(currency || 'usd').toLowerCase(),
      description: description || undefined,
      metadata,
      automatic_payment_methods: { enabled: true }
    };
    if (customerId) intentParams.customer = customerId;
    const feeQuote=stripe.qa_simulated?{feeCents:0,quoteId:null}:await quoteAgencyCardFee({agencyId:metadata.agency_id,connectedAccountId,amountCents:Number(intentParams.amount),currency:String(intentParams.currency).toLowerCase(),idempotencyKey});
    if(applicationFeeAmountCents>0&&feeQuote.feeCents>0)throw new Error('Two application fee policies cannot apply to the same payment');
    const applicationFee=feeQuote.feeCents||applicationFeeAmountCents;
    if(connectedAccountId&&applicationFee>0)intentParams.application_fee_amount=applicationFee;
    if(feeQuote.quoteId)intentParams.metadata={...metadata,agency_fee_quote_id:String(feeQuote.quoteId)};

    if(feeQuote.feeCents>0){delete intentParams.automatic_payment_methods;intentParams.payment_method_types=['card'];}
    return stripe.paymentIntents.create(intentParams, opts);
  }

  static async retrievePaymentIntent(paymentIntentId, connectedAccountId = null) {
    const stripe = await paymentStripe(connectedAccountId);
    return stripe.paymentIntents.retrieve(paymentIntentId, {}, connectOpts(connectedAccountId));
  }

  static async createDonationCheckout({amountCents,email,connectedAccountId,metadata,successUrl,cancelUrl,idempotencyKey}) {
    if (!connectedAccountId) throw new Error('Donations require the nonprofit’s connected Stripe account');
    return (await paymentStripe(connectedAccountId,metadata?.agency_id)).checkout.sessions.create({
      mode:'payment', payment_method_types:['card'], customer_email:email,
      line_items:[{quantity:1,price_data:{currency:'usd',unit_amount:amountCents,product_data:{name:'Donation to MH4Kidz',description:'General mission support. No goods or services are provided.'}}}],
      payment_intent_data:{metadata,description:'MH4Kidz charitable contribution'}, metadata,
      success_url:successUrl, cancel_url:cancelUrl
    }, {stripeAccount:connectedAccountId,idempotencyKey});
  }

  static async retrieveDonationPaymentIntent(paymentIntentId, connectedAccountId) {
    return (await paymentStripe(connectedAccountId)).paymentIntents.retrieve(paymentIntentId, {expand:['latest_charge']}, {stripeAccount:connectedAccountId});
  }

  static async refundPaymentIntent({ paymentIntentId, amountCents, connectedAccountId, idempotencyKey, metadata }) {
    const stripe=await paymentStripe(connectedAccountId,metadata?.agency_id);
    const intent=await stripe.paymentIntents.retrieve(paymentIntentId,{},connectOpts(connectedAccountId));
    return stripe.refunds.create({ payment_intent: paymentIntentId, amount: amountCents, metadata, ...(intent.application_fee_amount>0?{refund_application_fee:true}:{}) }, { ...connectOpts(connectedAccountId), idempotencyKey });
  }

  static async retrieveRefund(refundId, connectedAccountId) {
    return (await paymentStripe(connectedAccountId)).refunds.retrieve(refundId, {}, { stripeAccount: connectedAccountId });
  }

  static async cancelPaymentIntent(paymentIntentId, connectedAccountId) {
    return (await paymentStripe(connectedAccountId)).paymentIntents.cancel(paymentIntentId, {}, connectOpts(connectedAccountId));
  }

  // ─────────────────────────────────────────────────────────────────────────
  // Webhook
  // ─────────────────────────────────────────────────────────────────────────

  /**
   * Construct and verify a webhook event from Stripe.
   * Always call this before processing any webhook payload.
   *
   * Use STRIPE_CONNECT_WEBHOOK_SECRET for Connect events (they include
   * `event.account`), or STRIPE_WEBHOOK_SECRET for direct events.
   */
  static constructWebhookEvent(rawBody, signature, { connect = false, qaTest = false } = {}) {
    const config=qaTest?stripeConfiguration(450):null;
    if(qaTest&&!config.allowed)throw new Error('The isolated Stripe test configuration is not ready.');
    const stripe = qaTest?getStripe(config.secret):getStripe();
    const secret = qaTest
      ? (connect?process.env.QA_STRIPE_TEST_CONNECT_WEBHOOK_SECRET:process.env.QA_STRIPE_TEST_WEBHOOK_SECRET)||''
      : connect
      ? process.env.STRIPE_CONNECT_WEBHOOK_SECRET || ''
      : process.env.STRIPE_WEBHOOK_SECRET || '';

    if (!secret || secret === 'whsec_REPLACE_ME') {
      throw new Error(
        connect
          ? 'STRIPE_CONNECT_WEBHOOK_SECRET is not configured.'
          : 'STRIPE_WEBHOOK_SECRET is not configured.'
      );
    }
    return stripe.webhooks.constructEvent(rawBody, signature, secret);
  }
}

export default StripePaymentsService;
