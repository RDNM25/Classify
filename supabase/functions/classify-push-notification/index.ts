import { withSupabase } from "npm:@supabase/server@^1";
import { JWT } from "npm:google-auth-library@^10";

interface NotificationRow {
  id: string;
  recipient_user_id: string;
  assignment_id: string | null;
  announcement_id?: string | null;
  notification_type?: "assignment" | "announcement";
  title: string;
  message: string;
}

interface DatabaseWebhookPayload {
  type: "INSERT" | "UPDATE" | "DELETE";
  table: string;
  schema: string;
  record: NotificationRow;
}

interface FirebaseServiceAccount {
  project_id: string;
  client_email: string;
  private_key: string;
}

const json = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

Deno.serve(
  withSupabase({ auth: "secret" }, async (request, context) => {
    if (request.method !== "POST") return json({ error: "Method not allowed" }, 405);

    let payload: DatabaseWebhookPayload;
    try {
      payload = await request.json();
    } catch {
      return json({ error: "Invalid webhook payload" }, 400);
    }

    if (
      payload.type !== "INSERT" ||
      payload.schema !== "public" ||
      payload.table !== "classify_notifications" ||
      !payload.record?.id ||
      !payload.record.recipient_user_id
    ) {
      return json({ error: "Unsupported notification event" }, 400);
    }

    const serviceAccountJson = Deno.env.get("FIREBASE_SERVICE_ACCOUNT_JSON");
    if (!serviceAccountJson) return json({ error: "Push delivery is not configured" }, 503);

    let serviceAccount: FirebaseServiceAccount;
    try {
      serviceAccount = JSON.parse(serviceAccountJson);
    } catch {
      return json({ error: "Firebase service account configuration is invalid" }, 503);
    }
    if (!serviceAccount.project_id || !serviceAccount.client_email || !serviceAccount.private_key) {
      return json({ error: "Firebase service account configuration is incomplete" }, 503);
    }

    const { data: devices, error: deviceError } = await context.supabaseAdmin
      .from("classify_push_devices")
      .select("fcm_token")
      .eq("recipient_user_id", payload.record.recipient_user_id);

    if (deviceError) return json({ error: "Could not load recipient devices" }, 500);
    if (!devices?.length) return json({ sent: 0, failed: 0 });

    const jwtClient = new JWT({
      email: serviceAccount.client_email,
      key: serviceAccount.private_key,
      scopes: ["https://www.googleapis.com/auth/firebase.messaging"],
    });
    const accessToken = await new Promise<string>((resolve, reject) => {
      jwtClient.authorize((error, credentials) => {
        if (error) return reject(error);
        if (!credentials?.access_token) return reject(new Error("Missing Firebase access token"));
        resolve(credentials.access_token);
      });
    });

    let sent = 0;
    let failed = 0;
    await Promise.all(devices.map(async ({ fcm_token }) => {
      const response = await fetch(
        `https://fcm.googleapis.com/v1/projects/${serviceAccount.project_id}/messages:send`,
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${accessToken}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            message: {
              token: fcm_token,
              notification: {
                title: payload.record.title,
                body: payload.record.message,
              },
              data: {
                notificationId: payload.record.id,
                ...(payload.record.assignment_id ? { assignmentId: payload.record.assignment_id } : {}),
                ...(payload.record.announcement_id ? { announcementId: payload.record.announcement_id } : {}),
                notificationType: payload.record.notification_type || "assignment",
              },
              android: {
                priority: "high",
                notification: { channel_id: "classify_supabase_updates" },
              },
            },
          }),
        },
      );

      if (response.ok) {
        sent += 1;
        return;
      }

      failed += 1;
      const result = await response.json().catch(() => ({}));
      const errorCode = result?.error?.details?.find(
        (detail: { errorCode?: string }) => detail.errorCode,
      )?.errorCode;
      if (errorCode === "UNREGISTERED") {
        await context.supabaseAdmin
          .from("classify_push_devices")
          .delete()
          .eq("fcm_token", fcm_token);
      }
    }));

    return json({ sent, failed });
  }),
);
