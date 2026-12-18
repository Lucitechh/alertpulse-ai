import type { OutagePreset } from "../types/incident";

export const OUTAGE_PRESETS: OutagePreset[] = [
  {
    id: "webhook-401",
    label: "Webhook 401 Auth Storm",
    shortLabel: "Webhook 401 Storm",
    description: "401 unauthorized failures from partner endpoint with retry queue surging",
    logs: `2026-12-18T09:12:04.118Z ERROR [webhook-dispatcher-01] delivery_failed target=https://hooks.partner-erp.io/v2/events status=401 error="invalid_hmac_signature" event_id=evt_994812 attempt=1/8
2026-12-18T09:12:04.402Z ERROR [webhook-dispatcher-02] delivery_failed target=https://hooks.partner-erp.io/v2/events status=401 error="invalid_hmac_signature" event_id=evt_994813 attempt=1/8
2026-12-18T09:12:05.019Z WARN  [retry-scheduler] enqueueing event_id=evt_994812 queue=webhooks.retry depth=412 backoff=15s
2026-12-18T09:12:19.882Z ERROR [webhook-dispatcher-03] delivery_failed target=https://hooks.partner-erp.io/v2/events status=401 error="expired_signing_secret: key_v3 rotated" event_id=evt_994812 attempt=2/8
2026-12-18T09:12:20.114Z ERROR [webhook-dispatcher-01] delivery_failed target=https://hooks.partner-erp.io/v2/events status=401 error="invalid_hmac_signature" event_id=evt_994890 attempt=1/8
2026-12-18T09:13:02.507Z WARN  [redis-queue-monitor] queue=webhooks.retry depth=1480 growth_rate=+267/min consumer_lag=42s
2026-12-18T09:14:11.904Z ERROR [webhook-dispatcher-04] delivery_failed target=https://hooks.partner-erp.io/v2/events status=401 error="invalid_hmac_signature" event_id=evt_995104 attempt=3/8
2026-12-18T09:14:45.221Z ERROR [worker-pool] webhook-workers saturation=96% active=48/50 waiting_jobs=2910 oldest_job_age=161s
2026-12-18T09:15:30.008Z WARN  [redis-queue-monitor] queue=webhooks.retry depth=3640 dlq_overflow_risk=high memory_used=84%
2026-12-18T09:16:12.665Z ERROR [webhook-dispatcher-02] delivery_failed target=https://hooks.partner-erp.io/v2/events status=401 error="invalid_hmac_signature" event_id=evt_995441 attempt=4/8
2026-12-18T09:17:04.310Z WARN  [redis-queue-monitor] queue=webhooks.retry depth=4890 oldest_unacked=298s
2026-12-18T09:17:40.000Z TICKET [ZD-48210] customer="Northstar Logistics" priority=urgent subject="ERP invoice sync stopped updating after 09:10 UTC — 320 orders missing webhook confirmation"`,
  },
  {
    id: "smtp-timeouts",
    label: "SMTP Relay Timeouts",
    shortLabel: "SMTP Relay Timeouts",
    description: "Upstream mail relay timeouts causing deferred mail queue backlog",
    logs: `2026-12-18T08:41:10.204Z ERROR [postfix/smtp] connect to smtp-relay.us-east.internal[10.24.8.19]:587: Connection timed out (port=587, timeout=30s) queue_id=8F31A92C
2026-12-18T08:41:41.009Z ERROR [postfix/smtp] connect to smtp-relay.us-east.internal[10.24.8.19]:587: Connection timed out queue_id=8F31A99E
2026-12-18T08:42:05.774Z WARN  [mail-worker-02] relay=smtp-relay.us-east.internal status=421 4.4.2 "Service unavailable, connection idle timeout during STARTTLS"
2026-12-18T08:43:12.418Z ERROR [postfix/smtp] connect to smtp-relay.us-east.internal[10.24.8.20]:587: Connection timed out queue_id=9A04C11B
2026-12-18T08:45:00.112Z WARN  [postfix/qmgr] mail_queue_backlog active=180 deferred=890 total=1070 threshold=500
2026-12-18T08:46:19.650Z ERROR [auth-mailer] failed to dispatch password_reset_email user_id=usr_88219 latency=30014ms err="dial tcp 10.24.8.19:587: i/o timeout"
2026-12-18T08:47:02.331Z WARN  [dkim-signer] signing queue backed up waiting on downstream smtp-relay socket pool (pool_in_use=100/100)
2026-12-18T08:48:45.908Z ERROR [postfix/smtp] connect to smtp-relay.us-east.internal[10.24.8.19]:587: Connection timed out queue_id=9C77D20F
2026-12-18T08:50:00.044Z CRIT  [postfix/qmgr] mail_queue_backlog active=410 deferred=1930 total=2340 oldest_deferred=49m
2026-12-18T08:51:22.000Z TICKET [IT-19044] reporter="Customer Support Lead" subject="Users locked out — password reset and MFA verification emails delayed 45+ minutes"`,
  },
  {
    id: "sip-503",
    label: "SIP Trunk 503 Drops",
    shortLabel: "SIP Trunk 503 Drops",
    description: "Carrier SIP trunk returning 503 Service Unavailable with rising call drops",
    logs: `2026-12-18T09:02:11.045Z ERROR [sbc-edge-02] sip_invite_failed call_id=c91a8f-4410@10.12.4.8 trunk=trunk-primary.telco-gw.net:5060 status=503 "Service Unavailable - Circuit/channel congestion"
2026-12-18T09:02:14.229Z ERROR [sbc-edge-02] sip_invite_failed call_id=c91a91-4412@10.12.4.8 trunk=trunk-primary.telco-gw.net:5060 status=503 "Service Unavailable"
2026-12-18T09:02:30.002Z WARN  [kamailio] dispatcher_probe target=sip:trunk-primary.telco-gw.net:5060 method=OPTIONS timeout=4000ms consecutive_failures=3
2026-12-18T09:03:08.711Z ERROR [asterisk-pbx] chan_pjsip: Call terminated abnormally (cause=34 No circuit/channel available) active_calls=114 dropped_last_min=19
2026-12-18T09:03:45.190Z WARN  [rtpengine] media_timeout call_id=b772e0-1102@10.12.4.9 no_rtp_packets_for=15s action=teardown
2026-12-18T09:04:12.502Z ERROR [sbc-edge-02] sip_invite_failed call_id=c91b22-4490@10.12.4.8 trunk=trunk-primary.telco-gw.net:5060 status=503 "Service Unavailable"
2026-12-18T09:04:30.015Z ERROR [kamailio] marking gateway sip:trunk-primary.telco-gw.net:5060 state=PROBING failover_trunk=trunk-backup.telco-gw.net capacity=25%
2026-12-18T09:05:01.884Z CRIT  [voice-telemetry] call_drop_rate=38.6% baseline=0.4% failed_invites_5m=312 mos_score=2.1
2026-12-18T09:05:40.000Z TICKET [NOC-7712] reporter="Call Center Operations" subject="Inbound support callers hearing fast busy signal; agents experiencing mid-call audio drops"`,
  },
];
