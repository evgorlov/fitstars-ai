# Бенчмарки давления и усталости (собрано 18.11.2026)

Используются в load-rules.md §1 и §6а. Все цифры — внешние ориентиры; наши пороги — в правилах.

## Лимиты частоты (давление)
- Общий потолок ~5 сообщений в неделю по всем каналам плюс лимиты по каналам — Braze, «Don't Bury Your Customers in Notifications». https://www.braze.com/resources/articles/dont-bury-customers-notifications
- Push для фитнес-приложений: 2–3 в неделю для активных — потолок; выше растут opt-out. https://lifecyclearchitect.com/guides/engagement-optimization-for-fitness-apps/
- Airship: 46 % отключают push при 2–5 сообщениях в неделю. https://www.digia.tech/post/how-over-nudging-erodes-user-trust/
- Push-схема consumer-приложений: промо ≤ 1/день и ≤ 5/неделю; поведенческие ≤ 2/день с интервалом 4 ч; глобально ≤ 3/день без транзакционных. https://vmobify.com/blog/push-notification-strategy
- Email: 5 писем в неделю — порог, после которого растут жалобы. https://clean.email/blog/insights/email-industry-report-2026
- Email, осторожный старт: ≤ 3 маркетинговых письма на контакт за 7 дней. https://www.dailystory.com/blog/quick-tip-use-email-frequency-caps-to-prevent-list-fatigue/
- Промо-сообщения: 4 в месяц как стартовая линия; in-app — вне общего лимита. https://flarelane.com/en/blog/message-frequency-capping/

## Усталость
- Email отписки: средняя 0,11 %; < 0,2 % хорошо; 0,2–0,5 % — проблемы частоты/релевантности; > 0,5 % — разрыв с ожиданиями. https://www.emailservicebusiness.com/blog/unsubscribe-rate-data-2026-summary/ ; https://listclean.xyz/healthy-email-unsubscribe-rate-2026-benchmarks-and-best-practices/
- Push opt-out: 5–15 % mobile, 10–25 % web push; SMS отписки > 1 % устойчиво — тревога. https://emarsys.com/learn/blog/omnichannel-engagement-benchmarks/
- In-app: ранние признаки усталости — рост закрытий, ускорение закрытия, падение CTR. https://www.digia.tech/post/how-over-nudging-erodes-user-trust/

## Наши наблюдения
- Акция 26–31.10.2026: 389 543 экранных показа за 6 дней, прочтение 55 %, CTR 2,7 %; второй и третий поп-ап в сессии читают 7–20 % против 60–80 % у первого.
- Неделя 08–14.12.2026: 447 234 показа (×2,3 к предыдущей), прочтение 57 %, CTR 1,6 %.
