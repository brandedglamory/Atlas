import { validateAdapterRegistration } from "../integrations/adapter-contract.mjs";

async function writeRegistrationAudit(tx, userId, action, registrationId, details) {
  await tx.unsafe(
    "INSERT INTO audit_events(user_id,action,entity_type,entity_id,details) VALUES($1,$2,'integration_registration',$3,$4::jsonb)",
    [userId, action, registrationId, JSON.stringify(details)],
  );
}

export async function submitIntegrationRegistration(sql, userId, registration, registry) {
  const validation = validateAdapterRegistration(registration, registry);
  if (!validation.valid) return { ok: false, status: 400, errors: validation.errors };
  return sql.begin(async (tx) => {
    const rows = await tx.unsafe(
      "INSERT INTO integration_registrations(user_id,service_id,environment,registration,validation) VALUES($1,$2,$3,$4::jsonb,$5::jsonb) ON CONFLICT(user_id,service_id,environment) DO NOTHING RETURNING id,status,created_at",
      [userId, registration.service_id, registration.environment, JSON.stringify(registration), JSON.stringify(validation)],
    );
    if (!rows.length) {
      return { ok: false, status: 409, error: "A registration for this service and environment already exists" };
    }
    await writeRegistrationAudit(tx, userId, "integration.registration.submitted", rows[0].id, {
      serviceId: registration.service_id,
      environment: registration.environment,
      stagingEligible: false,
    });
    return {
      ok: true,
      id: rows[0].id,
      status: rows[0].status,
      submittedAt: rows[0].created_at,
      stagingEligible: false,
      approvalRequired: true,
      validation,
    };
  });
}

export async function approveIntegrationRegistration(sql, id, reviewerUserId, reviewerEmail, registry, reviewedAt) {
  return sql.begin(async (tx) => {
    const rows = await tx.unsafe(
      "SELECT id,user_id,service_id,environment,status,registration FROM integration_registrations WHERE id=$1 LIMIT 1",
      [id],
    );
    if (!rows.length) return { ok: false, status: 404, error: "Registration not found" };
    const row = rows[0];
    if (row.status !== "submitted") {
      return { ok: false, status: 409, error: "Only submitted registrations can be approved", currentStatus: row.status };
    }
    if (String(row.user_id) === String(reviewerUserId)) {
      return { ok: false, status: 403, error: "A different administrator must review this registration" };
    }
    const registration = typeof row.registration === "string" ? JSON.parse(row.registration) : row.registration;
    const validation = validateAdapterRegistration(registration, registry, {
      reviewerApproval: { approved: true, reviewed_at: reviewedAt, reviewer: reviewerEmail },
    });
    if (!validation.valid || !validation.stagingEligible) {
      return { ok: false, status: 409, error: "Registration has not passed all staging gates", errors: validation.errors, approvalErrors: validation.approvalErrors, stagingGateErrors: validation.stagingGateErrors };
    }
    const updated = await tx.unsafe(
      "UPDATE integration_registrations SET status='approved',validation=$1::jsonb,reviewer_user_id=$2,reviewed_at=$3,updated_at=now() WHERE id=$4 AND status='submitted' RETURNING id,status,reviewed_at",
      [JSON.stringify(validation), reviewerUserId, reviewedAt, id],
    );
    if (!updated.length) return { ok: false, status: 409, error: "Registration state changed during approval" };
    await writeRegistrationAudit(tx, reviewerUserId, "integration.registration.approved", id, {
      stagingEligible: true,
      executionEnabled: false,
      deploymentEnabled: false,
    });
    return {
      ok: true,
      id: updated[0].id,
      status: updated[0].status,
      reviewedAt: updated[0].reviewed_at,
      stagingEligible: true,
      executionEnabled: false,
      deploymentEnabled: false,
      validation,
    };
  });
}

export async function rejectIntegrationRegistration(sql, id, reviewerUserId, reviewedAt, reason) {
  return sql.begin(async (tx) => {
    const existing = await tx.unsafe(
      "SELECT user_id,status FROM integration_registrations WHERE id=$1 LIMIT 1",
      [id],
    );
    if (!existing.length) return { ok: false, status: 404, error: "Registration not found" };
    if (existing[0].status !== "submitted") {
      return { ok: false, status: 409, error: "Only submitted registrations can be rejected", currentStatus: existing[0].status };
    }
    if (String(existing[0].user_id) === String(reviewerUserId)) {
      return { ok: false, status: 403, error: "A different administrator must review this registration" };
    }
    const updated = await tx.unsafe(
      "UPDATE integration_registrations SET status='rejected',validation=validation || $1::jsonb,reviewer_user_id=$2,reviewed_at=$3,updated_at=now() WHERE id=$4 AND status='submitted' RETURNING id,status,reviewed_at",
      [JSON.stringify({ rejectionReason: reason }), reviewerUserId, reviewedAt, id],
    );
    if (!updated.length) return { ok: false, status: 409, error: "Registration state changed during rejection" };
    await writeRegistrationAudit(tx, reviewerUserId, "integration.registration.rejected", id, { reason });
    return { ok: true, id: updated[0].id, status: updated[0].status, reviewedAt: updated[0].reviewed_at };
  });
}

export async function listIntegrationRegistrations(sql, userId, isAdmin) {
  const rows = isAdmin
    ? await sql.unsafe(
      "SELECT r.id,r.user_id,u.email AS submitter_email,r.service_id,r.environment,r.status,r.registration,r.validation,r.reviewer_user_id,reviewer.email AS reviewer_email,r.created_at,r.reviewed_at FROM integration_registrations r JOIN users u ON u.id=r.user_id LEFT JOIN users reviewer ON reviewer.id=r.reviewer_user_id ORDER BY r.created_at DESC LIMIT 200",
    )
    : await sql.unsafe(
      "SELECT id,user_id,service_id,environment,status,registration,validation,reviewer_user_id,created_at,reviewed_at FROM integration_registrations WHERE user_id=$1 ORDER BY created_at DESC LIMIT 100",
      [userId],
    );
  return rows;
}
