import { z } from "zod";

export const toolSchemas = {
  create_user: {
    nom: z.string().min(2),
    prenom: z.string().min(2),
    email: z.string().email(),
    role: z.enum(["client", "professional", "admin"]),
    city: z.string().optional(),
    specialite: z.string().optional(),
  },
  list_users: {
    role: z.enum(["client", "professional", "admin"]).optional(),
    isActive: z.boolean().optional(),
    validation: z.string().min(1).optional(),
    limit: z.number().int().min(1).max(100).default(20),
  },
  get_appointments_summary: {
    fromDate: z.string().optional().describe("ISO date, ex: 2026-01-01"),
    toDate: z.string().optional().describe("ISO date, ex: 2026-12-31"),
  },
  update_appointment_status: {
    appointmentId: z.union([z.string().min(1), z.number().int().positive()]),
    newStatus: z.enum(["pending", "confirmed", "completed", "cancelled"]),
  },
  toggle_user_status: {
    userId: z.string().min(1),
    isActive: z.boolean(),
    reason: z.string().min(5, "Raison administrative obligatoire (min 5 caractères)"),
    confirm: z.boolean().default(false),
  },
};

export function createToolHandlers(client, auditFn) {
  return {
    async listUsers(rawArgs = {}) {
      const args = z.object(toolSchemas.list_users).parse(rawArgs);
      const users = await client.listUsers(args);
      return { count: users.length, users };
    },
    async createUser(rawArgs) {
      const parsed = z.object(toolSchemas.create_user).safeParse(rawArgs);
      if (!parsed.success) {
        return {
          success: false,
          errorCode: "VALIDATION_ERROR",
          retryable: true,
          hint: parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join(" | "),
        };
      }

      const existing = await client.getUserByEmail(parsed.data.email);
      if (existing) {
        return {
          success: false,
          errorCode: "EMAIL_ALREADY_EXISTS",
          retryable: false,
          hint: "Cet email existe déjà. Utilisez list_users pour vérifier son statut au lieu de recréer.",
          existingUser: existing,
        };
      }

      try {
        const created = await client.createUser(parsed.data);
        await auditFn({
          tool: "create_user",
          targetId: created.id,
          email: created.email,
          role: created.role,
          status: "EXECUTED",
        });
        return { success: true, user: created };
      } catch (err) {
        return {
          success: false,
          errorCode: "CREATION_FAILED",
          retryable: true,
          hint: err.message,
        };
      }
    },

    async getAppointmentsSummary(rawArgs = {}) {
      const args = z.object(toolSchemas.get_appointments_summary).parse(rawArgs);
      const appointments = await client.getAppointments(args);

      const byStatus = {};
      let highNoShowRiskCount = 0;

      for (const app of appointments) {
        const key = app.status || "unknown";
        byStatus[key] = (byStatus[key] || 0) + 1;
        if (typeof app.no_show_probability === "number" && app.no_show_probability >= 0.7) {
          highNoShowRiskCount++;
        }
      }

      const total = appointments.length;
      const cancelled = byStatus.cancelled || 0;

      return {
        total,
        byStatus,
        cancellationRate: total > 0 ? Number(((cancelled / total) * 100).toFixed(1)) : 0,
        highNoShowRiskCount,
      };
    },

    async updateAppointmentStatus(rawArgs) {
      const { appointmentId, newStatus } = z
        .object(toolSchemas.update_appointment_status)
        .parse(rawArgs);

      const updated = await client.updateAppointmentStatus(appointmentId, newStatus);
      if (!updated) {
        return { success: false, error: "APPOINTMENT_NOT_FOUND", appointmentId };
      }

      await auditFn({
        tool: "update_appointment_status",
        targetId: appointmentId,
        newStatus,
        status: "EXECUTED",
      });

      return { success: true, appointment: updated };
    },

    async toggleUserStatus(rawArgs) {
      const { userId, isActive, reason, confirm } = z
        .object(toolSchemas.toggle_user_status)
        .parse(rawArgs);

      const user = await client.getUserById(userId);
      if (!user) {
        return { success: false, error: "USER_NOT_FOUND", userId };
      }

      // Guardrail: Dry-run إذا لم يتم تأكيد التنفيذ
      if (!confirm) {
        return {
          success: false,
          dryRun: true,
          message: `Action bloquée par sécurité. Relancez avec confirm=true pour passer is_active à ${isActive}.`,
          targetUser: { id: user.id, email: user.email, role: user.role, currentIsActive: user.is_active },
          reason,
        };
      }

      const updated = await client.setUserActiveStatus(userId, isActive);
      await auditFn({
        tool: "toggle_user_status",
        targetId: userId,
        newIsActive: isActive,
        reason,
        status: "EXECUTED",
      });

      return { success: true, user: updated };
    },
  };
}