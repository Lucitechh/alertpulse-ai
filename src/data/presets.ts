import type { OutagePreset } from "../types/incident";

export const OUTAGE_PRESETS: OutagePreset[] = [
  {
    id: "webhook-401",
    label: "Webhook 401 Auth Storm",
    shortLabel: "Webhook 401 Storm",
    description: "401 unauthorized failures from partner endpoint with retry queue surging",
    logs: `2026-12-18T09:12:04Z ERROR [webhook-01] POST https://hooks.partner-erp.io/v2 status=401 err=invalid_hmac_signature
2026-12-18T09:12:05Z ERROR [webhook-02] POST https://hooks.partner-erp.io/v2 status=401 err=invalid_hmac_signature
2026-12-18T09:12:19Z ERROR [webhook-03] POST https://hooks.partner-erp.io/v2 status=401 err="expired_signing_secret key_v3"
2026-12-18T09:13:02Z WARN  [redis-queue] queue=webhooks.retry depth=1480 growth=+267/min
2026-12-18T09:14:11Z ERROR [webhook-04] POST https://hooks.partner-erp.io/v2 status=401 attempt=3/8
2026-12-18T09:14:45Z ERROR [worker-pool] webhook-workers saturation=96% waiting_jobs=2910
2026-12-18T09:15:30Z WARN  [redis-queue] queue=webhooks.retry depth=3640 dlq_risk=high
2026-12-18T09:16:40Z WARN  [redis-queue] queue=webhooks.retry depth=4890 oldest_unacked=298s
2026-12-18T09:17:15Z TICKET [ZD-48210] Northstar Logistics: ERP invoice sync stopped at 09:10 UTC`,
  },
  {
    id: "smtp-timeouts",
    label: "SMTP Relay Timeouts",
    shortLabel: "SMTP Relay Timeouts",
    description: "Upstream mail relay timeouts causing deferred mail queue backlog",
    logs: `2026-12-18T08:41:10Z ERROR [postfix/smtp] connect smtp-relay.us-east.internal:587 Connection timed out
2026-12-18T08:41:41Z ERROR [postfix/smtp] connect smtp-relay.us-east.internal:587 Connection timed out
2026-12-18T08:42:05Z WARN  [mail-worker] status=421 4.4.2 idle timeout during STARTTLS
2026-12-18T08:45:00Z WARN  [postfix/qmgr] mail_queue active=180 deferred=890 total=1070
2026-12-18T08:46:19Z ERROR [auth-mailer] password_reset_email failed dial tcp 10.24.8.19:587 i/o timeout
2026-12-18T08:47:02Z WARN  [dkim-signer] socket pool exhausted (100/100 in use)
2026-12-18T08:48:45Z ERROR [postfix/smtp] connect smtp-relay.us-east.internal:587 Connection timed out
2026-12-18T08:50:00Z CRIT  [postfix/qmgr] mail_queue active=410 deferred=1930 oldest_deferred=49m
2026-12-18T08:51:22Z TICKET [IT-19044] Support Lead: Password reset and MFA emails delayed 45+ minutes`,
  },
  {
    id: "sip-503",
    label: "SIP Trunk 503 Drops",
    shortLabel: "SIP Trunk 503 Drops",
    description: "Carrier SIP trunk returning 503 Service Unavailable with rising call drops",
    logs: `2026-12-18T09:02:11Z ERROR [sbc-edge-02] sip_invite trunk=trunk-primary.telco-gw.net:5060 status=503 Circuit congestion
2026-12-18T09:02:14Z ERROR [sbc-edge-02] sip_invite trunk=trunk-primary.telco-gw.net:5060 status=503 Service Unavailable
2026-12-18T09:02:30Z WARN  [kamailio] OPTIONS probe trunk-primary.telco-gw.net:5060 timeout=4000ms failures=3
2026-12-18T09:03:08Z ERROR [asterisk-pbx] cause=34 No circuit available dropped_last_min=19
2026-12-18T09:03:45Z WARN  [rtpengine] media_timeout no_rtp_packets_for=15s action=teardown
2026-12-18T09:04:30Z ERROR [kamailio] trunk-primary=PROBING failover=trunk-backup capacity=25%
2026-12-18T09:05:01Z CRIT  [voice-telemetry] call_drop_rate=38.6% baseline=0.4% failed_invites_5m=312
2026-12-18T09:05:40Z TICKET [NOC-7712] Call Center: Inbound callers getting fast busy and mid-call drops`,
  },
];
