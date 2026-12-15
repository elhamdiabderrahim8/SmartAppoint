import { createClient } from "@supabase/supabase-js";

export const SAFE_USER_COLUMNS =
  "id, nom, prenom, email, role, is_active, validation, city, specialite, categorie, rating, created_at";

export function createSmartAppointClient(supabaseUrl, serviceRoleKey) {
  if (!supabaseUrl || !serviceRoleKey) {
    throw new Error("Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in .env");
  }

  const supabase = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  return {
    async listUsers({ role, isActive, validation, limit = 20 }) {
      let query = supabase
        .from("utilisateur")
        .select(SAFE_USER_COLUMNS)
        .order("created_at", { ascending: false })
        .limit(limit);

      if (role) query = query.eq("role", role);
      if (typeof isActive === "boolean") query = query.eq("is_active", isActive);
      if (validation) query = query.eq("validation", validation);

      const { data, error } = await query;
      if (error) throw new Error(`DB_ERROR: ${error.message}`);
      return data ?? [];
    },

    async getAppointments({ fromDate, toDate }) {
      let query = supabase
        .from("Appointment")
        .select("id, status, payment_status, no_show_probability, date_heure, created_at");

      if (fromDate) query = query.gte("date_heure", fromDate);
      if (toDate) query = query.lte("date_heure", toDate);

      const { data, error } = await query;
      if (error) throw new Error(`DB_ERROR: ${error.message}`);
      return data ?? [];
    },

    async updateAppointmentStatus(appointmentId, newStatus) {
      const { data, error } = await supabase
        .from("Appointment")
        .update({ status: newStatus })
        .eq("id", appointmentId)
        .select("id, status, date_heure")
        .maybeSingle();

      if (error) throw new Error(`DB_ERROR: ${error.message}`);
      return data; // null إذا كان الموعد غير موجود
    },

    async getUserById(userId) {
      const { data, error } = await supabase
        .from("utilisateur")
        .select(SAFE_USER_COLUMNS)
        .eq("id", userId)
        .maybeSingle();

      if (error) throw new Error(`DB_ERROR: ${error.message}`);
      return data;
    },

    async setUserActiveStatus(userId, isActive) {
      const { data, error } = await supabase
        .from("utilisateur")
        .update({ is_active: isActive })
        .eq("id", userId)
        .select(SAFE_USER_COLUMNS)
        .maybeSingle();

      if (error) throw new Error(`DB_ERROR: ${error.message}`);
      return data;
    },
    async getUserByEmail(email) {
      const { data, error } = await supabase
        .from("utilisateur")
        .select(SAFE_USER_COLUMNS)
        .eq("email", email)
        .maybeSingle();

      if (error) throw new Error(`DB_ERROR: ${error.message}`);
      return data;
    },

    async createUser({ nom, prenom, email, role, city, specialite, password }) {
      // 1) إنشاء الحساب في Supabase Auth أولاً لمنع مشكلة الحسابات اليتيمة
      const tempPassword = password || `Smart#${Math.random().toString(36).slice(-8)}!1`;
      const { data: authData, error: authError } = await supabase.auth.admin.createUser({
        email,
        password: tempPassword,
        email_confirm: true,
      });

      if (authError) throw new Error(`AUTH_ERROR: ${authError.message}`);

      // 2) إنشاء السطر المقابل في جدول utilisateur بنفس الـ ID
      const { data, error } = await supabase
        .from("utilisateur")
        .insert({
          id: authData.user.id,
          nom,
          prenom,
          email,
          role,
          city: city || null,
          specialite: specialite || null,
          is_active: true,
          validation: role === "professional" ? "a valider" : "valide",
        })
        .select(SAFE_USER_COLUMNS)
        .single();

      // Rollback تلقائي في حال فشل الإدراج في الجدول
      if (error) {
        await supabase.auth.admin.deleteUser(authData.user.id);
        throw new Error(`DB_ERROR: ${error.message}`);
      }

      return data;
    },
  };
}