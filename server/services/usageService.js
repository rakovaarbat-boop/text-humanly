'use strict';

const { tooMany } = require('../lib/validate.js');

const today = () => new Date().toISOString().slice(0, 10);

/** Тарифы: гость без регистрации, базовый и Pro. */
const PLANS = {
  guest: {
    id: 'guest',
    name: 'Гость',
    description: 'Попробовать без регистрации',
  },
  free: {
    id: 'free',
    name: 'Базовый',
    description: 'Для регулярной работы с текстами',
  },
  pro: {
    id: 'pro',
    name: 'Pro',
    description: 'Больше генераций и приоритетная очередь',
  },
};

/**
 * Тариф пользователя с учётом срока действия Pro.
 * Просроченный Pro автоматически считается базовым.
 */
function planOf(user) {
  if (!user) return 'guest';
  const plan = user.plan === 'pro' ? 'pro' : 'free';
  if (plan === 'pro' && user.plan_expires_at) {
    const expires = new Date(user.plan_expires_at).getTime();
    if (Number.isFinite(expires) && expires < Date.now()) return 'free';
  }
  return plan;
}

function createUsageService(db, config) {
  const select = db.prepare(
    'SELECT generations_used FROM usage_counters WHERE session_key = ? AND date = ?'
  );
  const upsert = db.prepare(
    `INSERT INTO usage_counters (session_key, date, generations_used)
     VALUES (?, ?, 1)
     ON CONFLICT(session_key, date) DO UPDATE SET generations_used = generations_used + 1`
  );

  return {
    PLANS,
    planOf,

    /**
     * Дневной лимит для сессии.
     * `null` означает безлимит — так работает флаг unlimited в админке.
     */
    limitFor(user) {
      if (!user) return config.guestDailyLimit;
      if (Number(user.unlimited) === 1) return null;
      return planOf(user) === 'pro' ? config.proDailyLimit : config.defaultUserLimit;
    },

    /** Сколько генераций осталось у сессии на сегодня. */
    getState(sessionKey, limit) {
      const row = select.get(sessionKey, today());
      const used = row ? row.generations_used : 0;

      if (limit === null) {
        return {
          used,
          total: null,
          remaining: null,
          unlimited: true,
          resetsAt: '00:00',
        };
      }

      return {
        used,
        total: limit,
        remaining: Math.max(0, limit - used),
        unlimited: false,
        resetsAt: '00:00',
      };
    },

    /** Проверяет лимит и списывает одну генерацию. */
    consume(sessionKey, limit) {
      const state = this.getState(sessionKey, limit);
      // Безлимит: считаем расход, но не блокируем.
      if (limit !== null && state.used >= limit) {
        throw tooMany(`Достигнут лимит ${limit} генераций в день`, {
          limit,
          used: state.used,
          resetsAt: state.resetsAt,
        });
      }
      upsert.run(sessionKey, today());
      return this.getState(sessionKey, limit);
    },

    /** Полное описание тарифов для витрины в кабинете. */
    plans() {
      return [
        {
          ...PLANS.guest,
          dailyLimit: config.guestDailyLimit,
          unlimited: false,
          price: 0,
        },
        {
          ...PLANS.free,
          dailyLimit: config.defaultUserLimit,
          unlimited: false,
          price: 0,
        },
        {
          ...PLANS.pro,
          dailyLimit: config.proDailyLimit,
          unlimited: false,
          price: config.proPriceRub,
        },
      ];
    },

    /** Сессия: тариф, лимит и его состояние. */
    describe(user, sessionKey) {
      const plan = planOf(user);
      const unlimited = Boolean(user) && Number(user.unlimited) === 1;
      const limit = this.limitFor(user);

      return {
        plan,
        planName: unlimited ? 'Безлимит' : PLANS[plan].name,
        unlimited,
        planExpiresAt: user?.plan_expires_at || null,
        dailyLimit: limit,
        limit: this.getState(sessionKey, limit),
      };
    },
  };
}

module.exports = { createUsageService, today, planOf, PLANS };
