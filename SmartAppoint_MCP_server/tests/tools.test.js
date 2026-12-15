import { jest, describe, test, expect } from "@jest/globals";
import { createToolHandlers } from "../src/tools/handlers.js";
import { SAFE_USER_COLUMNS } from "../src/services/smartAppointClient.js";

describe("SmartAppoint MCP Tools & Security Guardrails", () => {
  test("PII Guard: SAFE_USER_COLUMNS ne doit jamais exposer password, cin ou last_login_ip", () => {
    expect(SAFE_USER_COLUMNS).not.toMatch(/password/i);
    expect(SAFE_USER_COLUMNS).not.toMatch(/\bcin\b/i);
    expect(SAFE_USER_COLUMNS).not.toMatch(/last_login_ip/i);
  });

  test("getAppointmentsSummary calcule correctement les statuts, le taux d'annulation et le risque no-show", async () => {
    const mockClient = {
      getAppointments: jest.fn().mockResolvedValue([
        { id: 1, status: "completed", no_show_probability: 0.1 },
        { id: 2, status: "cancelled", no_show_probability: 0.85 },
        { id: 3, status: "cancelled", no_show_probability: 0.72 },
        { id: 4, status: "confirmed", no_show_probability: 0.2 },
      ]),
    };
    const handlers = createToolHandlers(mockClient, jest.fn());
    const res = await handlers.getAppointmentsSummary({});

    expect(res.total).toBe(4);
    expect(res.byStatus).toEqual({ completed: 1, cancelled: 2, confirmed: 1 });
    expect(res.cancellationRate).toBe(50);
    expect(res.highNoShowRiskCount).toBe(2);
  });

  test("toggleUserStatus bloque l'exécution en mode dry-run si confirm=false", async () => {
    const mockClient = {
      getUserById: jest.fn().mockResolvedValue({
        id: "u1",
        email: "pro@test.tn",
        role: "professional",
        is_active: true,
      }),
      setUserActiveStatus: jest.fn(),
    };
    const mockAudit = jest.fn();
    const handlers = createToolHandlers(mockClient, mockAudit);

    const res = await handlers.toggleUserStatus({
      userId: "u1",
      isActive: false,
      reason: "Signalement client vérifié",
      confirm: false,
    });

    expect(res.dryRun).toBe(true);
    expect(mockClient.setUserActiveStatus).not.toHaveBeenCalled();
    expect(mockAudit).not.toHaveBeenCalled();
  });

  test("toggleUserStatus exécute et journalise uniquement quand confirm=true", async () => {
    const mockClient = {
      getUserById: jest.fn().mockResolvedValue({
        id: "u1",
        email: "pro@test.tn",
        role: "professional",
        is_active: true,
      }),
      setUserActiveStatus: jest.fn().mockResolvedValue({ id: "u1", is_active: false }),
    };
    const mockAudit = jest.fn().mockResolvedValue({});
    const handlers = createToolHandlers(mockClient, mockAudit);

    const res = await handlers.toggleUserStatus({
      userId: "u1",
      isActive: false,
      reason: "Suspension temporaire validée",
      confirm: true,
    });

    expect(res.success).toBe(true);
    expect(mockClient.setUserActiveStatus).toHaveBeenCalledWith("u1", false);
    expect(mockAudit).toHaveBeenCalledTimes(1);
  });

  test("updateAppointmentStatus gère proprement un ID inexistant (404)", async () => {
    const mockClient = {
      updateAppointmentStatus: jest.fn().mockResolvedValue(null),
    };
    const mockAudit = jest.fn();
    const handlers = createToolHandlers(mockClient, mockAudit);

    const res = await handlers.updateAppointmentStatus({
      appointmentId: 9999,
      newStatus: "cancelled",
    });

    expect(res.success).toBe(false);
    expect(res.error).toBe("APPOINTMENT_NOT_FOUND");
    expect(mockAudit).not.toHaveBeenCalled();
  });
});