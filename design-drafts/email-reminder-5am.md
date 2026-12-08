# Design Draft: Daily 5 AM Email Reminder

## Overview
This feature provides a daily email reminder sent at 5 AM to the user. The system uses the existing plugin job scheduler with cron expressions and the AgentMail email service.

## Cron Schedule
- **Expression**: `0 5 * * *`
- **Meaning**: Every day at minute 0, hour 5 (5:00 AM)
- **Fields**: minute=0, hour=5, day-of-month=*, month=*, day-of-week=*

## Architecture

### 1. Plugin Job Registration
Register a new plugin job with the scheduler that runs daily at 5 AM.

```typescript
// In plugin registration or initialization
scheduler.registerPlugin("daily-reminder", {
  jobKey: "daily-email-reminder",
  schedule: "0 5 * * *",  // 5 AM daily
  pluginId: "daily-reminder-handler",
});
```

### 2. Job Handler
The job handler sends an email reminder using the AgentMail service.

**Input Requirements**:
- `endpointId`: The AgentMail inbox endpoint ID
- `text`: The reminder message body
- `idempotencyKey`: UUID to prevent duplicate sends

**Email Content Design**:
```
Subject: Daily Reminder - 5 AM

Hello,

This is your daily reminder sent at 5:00 AM.

[Reminder content can be configured per user]

---
Sent via Paperclip automated system
```

### 3. Cron Configuration
The job is configured with cron expression `0 5 * * *` which means:
- Minute: 0 (top of the hour)
- Hour: 5 (5 AM)
- Day of month: * (every day)
- Month: * (every month)
- Day of week: * (every day of week)

### 4. Email Sending Flow
1. Scheduler tick at 5:00 AM triggers the job
2. Job retrieves the user's AgentMail inbox
3. Email is sent with the reminder content
4. Delivery is tracked via the existing email delivery system
5. Idempotency key prevents duplicate sends if the job runs multiple times

### 5. User Configuration
Users can configure:
- **Enabled**: Turn the reminder on/off
- **Custom message**: Personalize the reminder text
- **Recipient**: Choose email address (defaults to their registered AgentMail inbox)

### 6. Existing Infrastructure Usage
- **Plugin job scheduler**: Already exists in `server/src/services/plugin-job-scheduler.ts`
- **Cron utility**: Already exists in `server/src/services/cron.ts`
- **AgentMail email service**: Already exists in `server/src/services/email-channels.ts`
- **Email sending**: Already supported via `agentmail_send` tool

### 7. Risks and Considerations
- **Timezone**: The 5 AM is in server timezone (likely UTC). Users in other timezones (e.g., Asia/Shanghai as noted in the task) should be aware.
- **Reliability**: The scheduler runs every 30 seconds (`tickIntervalMs = 30_000`). Missed ticks are caught on next tick.
- **Idempotency**: The job uses idempotency keys to prevent duplicate emails.
- **Rate limiting**: Respect existing email sending rate limits.

### 8. Follow-up Tasks
- [ ] Register the plugin job with the scheduler
- [ ] Implement the job handler that sends the email
- [ ] Create user configuration UI for enabling/disabling
- [ ] Test the cron schedule triggers at 5 AM
- [ ] Add timezone handling if needed
- [ ] Document the feature for users

### 9. Assumptions
- The server runs in a timezone-aware environment
- Users have an active AgentMail inbox configured
- The plugin job scheduler is running (started via `app.ts`)
- Existing email sending infrastructure is operational

### 10. Dependencies
- No new external dependencies required
- Uses existing cron, scheduler, and email infrastructure