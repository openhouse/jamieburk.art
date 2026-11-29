import assert from "node:assert/strict";
import test from "node:test";
import { createHash } from "node:crypto";
import { hasWithdrawnPhotoCredit } from "../photo-knowledge/withdrawn-credits.mjs";

import {
  computePhotoBindingFingerprintFromModel,
  evaluatePhotoKnowledgeModel,
  loadPhotoKnowledgeModel,
  renderPhotoReport
} from "../photo-knowledge/lib.mjs";

let loaded;
const socialPreviewSourcePath = "apps/www/src/data/social-preview.ts";
const historicalSelectedRenderSha =
  "1f83d66b7e35e8a3a955819cf2104b79a88c9a8bd3953fd6fa691143bdb6da42";

async function baselineModel() {
  if (!loaded) loaded = await loadPhotoKnowledgeModel();
  const model = structuredClone(loaded);
  // Hypothetical historical-render fixture only: no source or approval record is
  // written. The actual current renderer is tested separately below.
  model.sourceTexts[socialPreviewSourcePath] = model.sourceTexts[
    socialPreviewSourcePath
  ].replace(/(sha256:\s*")[a-f0-9]{64}("\s*)/, `$1${historicalSelectedRenderSha}$2`);
  model.candidateReceipt = {
    candidateFingerprint: model.candidate.fingerprint,
    candidateFileCount: model.candidate.fileCount,
    baseCommit: "fea303e54c6b5fae36caee872a2a7450501f9e11",
    derivativeSha256: model.canary.derivative.sha256,
    privateBindingVerification: "verified",
    production: "open",
    indexing: "open",
    automatedApproval: false
  };
  return model;
}

function attachCarriedForwardReceipt(model) {
  const binding = computePhotoBindingFingerprintFromModel(model);
  model.candidateReceipt = {
    candidateFingerprint: model.candidate.fingerprint,
    candidateFileCount: model.candidate.fileCount,
    baseCommit: "fea303e54c6b5fae36caee872a2a7450501f9e11",
    derivativeSha256: model.canary.derivative.sha256,
    privateBindingVerification: "verified-carried-forward",
    carryForwardPolicyVersion: 1,
    bindingRelevantFingerprint: binding.fingerprint,
    bindingRelevantItemCount: binding.itemCount,
    carriedForwardFromCandidateFingerprint: "1".repeat(64),
    carriedForwardFromCandidateFileCount: 217,
    carriedForwardFromSourceCommit: "2".repeat(40),
    carriedForwardFromReceiptSha256: "3".repeat(64),
    carriedForwardFromPrivateBindingVerification: "verified",
    production: "open",
    indexing: "open",
    automatedApproval: false
  };
}

function appendPendingPhoto(model) {
  const pending = {
    id: "pending-test",
    wikiId: null,
    knowledgeStatus: "phase-2-reconciliation-pending",
    placementIds: [],
    releaseState: {
      publicGit: "approved",
      staging: "approved",
      production: "open",
      indexing: "open"
    }
  };
  model.publicPhotoManifest.push(pending);
  return pending;
}

test("hypothetical historical-render East River fixture passes every hard gate and criterion", async () => {
  const result = evaluatePhotoKnowledgeModel(await baselineModel());
  assert.equal(result.passed, true);
  assert.deepEqual(result.failedHardGates, []);
  assert.deepEqual(result.failedCriteria, []);
});

test("the generated placement inventory includes the social-preview occurrence", async () => {
  const model = await baselineModel();
  const report = renderPhotoReport(model, evaluatePhotoKnowledgeModel(model), "placements");
  assert.match(report, /projection|Public photo placements/);
  assert.match(report, /`\/opengraph-image`/);
  assert.match(report, /derivative\.photo\.east-river\.social-preview\.v1/);
  assert.match(report, /Photo: Elana Gordon|Photograph by Elana Gordon/);
  assert.doesNotMatch(report, /undefined/);
});

test("private source locators fail closed", async () => {
  const model = await baselineModel();
  model.sourceTexts["docs/knowledge-bank/fixture.md"] = "/Users/example/Photos Library.photoslibrary";
  const result = evaluatePhotoKnowledgeModel(model);
  assert.equal(result.checks.no_private_locator_leakage, false);
});

test("public project-site UUID filenames do not become private locator findings", async () => {
  const model = await baselineModel();
  model.sourceTexts[
    "docs/knowledge-bank/assets/photographs/project-sites/public-uuid.md"
  ] =
    `---
id: asset.photo.project-site.example-93383c1e-5096-48d2-9667-1b4f82221c88
canonical_path: docs/knowledge-bank/assets/photographs/project-sites/example-93383c1e-5096-48d2-9667-1b4f82221c88.md
family_hint: 93383c1e-5096-48d2-9667-1b4f82221c88
original_public_urls:
  - https://example.org/content/images/93383C1E-5096-48D2-9667-1B4F82221C88.jpeg
archived_evidence_urls:
  - https://web.archive.org/web/20260101000000id_/https://example.org/content/images/93383C1E-5096-48D2-9667-1B4F82221C88.jpeg
---
Held public image source, not a private catalog binding.
`;
  const result = evaluatePhotoKnowledgeModel(model);
  assert.equal(result.checks.no_private_locator_leakage, true);
});

for (const [name, source] of [
  ["a bare catalog UUID", "Photo UUID: 123e4567-e89b-42d3-a456-426614174000"],
  ["a native Photos identifier", "PHAsset.localIdentifier: opaque-catalog-id/L0/001"],
  ["a SQLite Photos identifier", "ZUUID: opaque-catalog-id"],
  ["a private temporary path", "/private/tmp/photo-review/selection.json"],
  ["a temporary path", "/tmp/photo-review/selection.json"],
  ["a file URI", "file:///photo-review/selection.json"],
  ["a Photos library locator", "Example.photoslibrary/database/Photos.sqlite"],
  ["an unsupported derived family identifier", "---\nfamily_hint: 123e4567-e89b-42d3-a456-426614174000\n---\n"],
  ["an archive URL without an original public source", "---\narchived_evidence_urls:\n  - https://web.archive.org/web/20260101000000id_/https://example.org/123e4567-e89b-42d3-a456-426614174000.jpeg\n---\n"]
]) {
  test(`project-site census exemption cannot hide ${name}`, async () => {
    const model = await baselineModel();
    model.sourceTexts["docs/knowledge-bank/assets/photographs/project-sites/private-fixture.md"] = source;
    const result = evaluatePhotoKnowledgeModel(model);
    assert.equal(result.checks.no_private_locator_leakage, false);
    assert.equal(result.passed, false);
  });
}

for (const [name, suffix] of [
  ["a private identifier field", "\nprivate_catalog_uuid: 93383C1E-5096-48D2-9667-1B4F82221C88\n---\n"],
  ["a frontmatter comment", "\nfamily_hint: 93383C1E-5096-48D2-9667-1B4F82221C88 # Private catalog UUID: 93383C1E-5096-48D2-9667-1B4F82221C88\n---\n"],
  ["a hyphenated private field", "\nprivate-urls:\n  - https://example.org/93383C1E-5096-48D2-9667-1B4F82221C88.jpeg\n---\n"],
  ["a body identifier", "\n---\nCatalog UUID: 93383C1E-5096-48D2-9667-1B4F82221C88\n"],
  ["a query-string identifier", "\narchived_evidence_urls:\n  - https://web.archive.org/web/20260101000000id_/https://example.org/93383C1E-5096-48D2-9667-1B4F82221C88.jpeg?private_id=93383C1E-5096-48D2-9667-1B4F82221C88\n---\n"]
]) {
  test(`a public UUID cannot whitelist ${name}`, async () => {
    const model = await baselineModel();
    model.sourceTexts["docs/knowledge-bank/assets/photographs/project-sites/public-and-private.md"] =
      "---\noriginal_public_urls:\n  - https://example.org/93383C1E-5096-48D2-9667-1B4F82221C88.jpeg" + suffix;
    const result = evaluatePhotoKnowledgeModel(model);
    assert.equal(result.checks.no_private_locator_leakage, false);
    assert.equal(result.passed, false);
  });
}

test("project-site census files still reject private paths", async () => {
  const model = await baselineModel();
  model.sourceTexts[
    "docs/knowledge-bank/assets/photographs/project-sites/private-path.md"
  ] = "/Volumes/archive/Photos Library.photoslibrary";
  const result = evaluatePhotoKnowledgeModel(model);
  assert.equal(result.checks.no_private_locator_leakage, false);
});

test("a modified derivative checksum fails closed", async () => {
  const model = await baselineModel();
  model.derivativeSha = "0".repeat(64);
  const result = evaluatePhotoKnowledgeModel(model);
  assert.equal(result.checks.derivative_integrity_and_metadata_stripping, false);
});

test("source-bearing WebP metadata fails closed", async () => {
  const model = await baselineModel();
  model.webp.chunks.push("EXIF");
  const result = evaluatePhotoKnowledgeModel(model);
  assert.equal(result.checks.derivative_integrity_and_metadata_stripping, false);
});

test("creator and archive custody cannot collapse into one attribution", async () => {
  const model = await baselineModel();
  model.recordsById[model.canary.assetId].statements = model.recordsById[
    model.canary.assetId
  ].statements.filter((item) => item.id !== "statement.photo.east-river.custody.v1");
  const result = evaluatePhotoKnowledgeModel(model);
  assert.equal(result.checks.creator_credit_and_custody_distinct, false);
});

test("a corrected creator credit cannot retain the pre-identification boundary", async () => {
  const model = await baselineModel();
  model.portfolioPhotos.eastRiver.publicUseBoundary =
    "Authorized by Jamie for this portfolio layout; no third-party authorship or rights are asserted.";
  const result = evaluatePhotoKnowledgeModel(model);
  assert.equal(result.checks.creator_credit_and_custody_distinct, false);
  assert.equal(result.passed, false);
});

test("a production-approved permission mutation fails the open human gate", async () => {
  const model = await baselineModel();
  model.recordsById[model.canary.permissionSourceId].permission_capsule.production = "approved";
  const result = evaluatePhotoKnowledgeModel(model);
  assert.equal(result.checks.permission_scope_exact_and_fail_closed, false);
});

test("a changed crop scope fails exact permission", async () => {
  const model = await baselineModel();
  model.recordsById[model.canary.permissionSourceId].permission_capsule.derivative_scope =
    "Any future crop";
  const result = evaluatePhotoKnowledgeModel(model);
  assert.equal(result.checks.permission_scope_exact_and_fail_closed, false);
});

test("social-preview in-image credit cannot drift from creator-authorized optional", async () => {
  const model = await baselineModel();
  model.recordsById[
    model.canary.permissionSourceId
  ].permission_capsule.social_preview = {
    in_image_credit: "required"
  };
  const result = evaluatePhotoKnowledgeModel(model);
  assert.equal(result.checks.permission_scope_exact_and_fail_closed, false);
});

test("an unsupported caption assertion fails closed", async () => {
  const model = await baselineModel();
  model.recordsById[model.canary.placementId].caption.assertions.push(
    "statement.photo.east-river.recurring-journey.v1"
  );
  const result = evaluatePhotoKnowledgeModel(model);
  assert.equal(result.checks.caption_assertions_source_bound, false);
});

test("manifest and Wiki placement drift fails closed", async () => {
  const model = await baselineModel();
  model.portfolioPhotos.eastRiver.placementIds = [];
  const result = evaluatePhotoKnowledgeModel(model);
  assert.equal(result.checks.manifest_wiki_placement_alignment, false);
});

test("a missing case-study creator credit fails manifest alignment", async () => {
  const model = await baselineModel();
  model.portfolioPhotos.nycacShoestringFacilitation.credit = "";
  const result = evaluatePhotoKnowledgeModel(model);
  assert.equal(result.checks.manifest_wiki_placement_alignment, false);
  assert.equal(result.passed, false);
});

test("project photographs use their exact courtesy credits when no creator is verified", async () => {
  const model = await baselineModel();
  const result = evaluatePhotoKnowledgeModel(model);
  assert.equal(result.checks.project_courtesy_credit_policy, true);
});

test("an incorrect named photographer fails the project courtesy policy", async () => {
  const model = await baselineModel();
  model.portfolioPhotos.nycacShoestringFacilitation.credit =
    "Photograph by Example Photographer.";
  const result = evaluatePhotoKnowledgeModel(model);
  assert.equal(result.checks.project_courtesy_credit_policy, false);
  assert.equal(result.passed, false);
});

test("withdrawn credits match imported names and graph slugs without matching unrelated names", () => {
  const example = "samriver";
  const signatures = new Map([[example.length, createHash("sha256").update(example).digest("hex")]]);
  for (const text of ["Sam River", "sam-river", "SAM_RIVER", "SamRiver", "person.sam.river"]) {
    assert.equal(hasWithdrawnPhotoCredit(text, signatures), true);
  }
  assert.equal(hasWithdrawnPhotoCredit("Sam Rivera", signatures), false);
});

test("a creator claim on a coalition asset cannot hide behind a valid courtesy caption", async () => {
  const model = await baselineModel();
  const asset = model.recordsById[model.portfolioPhotos.nycacShoestringFacilitation.wikiId];
  asset.creator_state = "identified";
  asset.statements.push({property: "creator", value: "Example photographer", rank: "preferred"});
  assert.equal(evaluatePhotoKnowledgeModel(model).checks.project_courtesy_credit_policy, false);
});

test("archive-process language fails the public photo credit policy", async () => {
  const model = await baselineModel();
  model.portfolioPhotos.sundayDinnerSharedMap.credit =
    "Photographer not identified in the retained export.";
  const result = evaluatePhotoKnowledgeModel(model);
  assert.equal(result.checks.project_courtesy_credit_policy, false);
  assert.equal(result.passed, false);
});

test("revocation cannot leave an active occurrence valid", async () => {
  const model = await baselineModel();
  model.recordsById[model.canary.permissionSourceId].permission_capsule.public_git = "revoked";
  const result = evaluatePhotoKnowledgeModel(model);
  assert.equal(result.checks.permission_scope_exact_and_fail_closed, false);
});

test("removing rollback instructions fails closed", async () => {
  const model = await baselineModel();
  delete model.recordsById[model.canary.placementId].rollback;
  const result = evaluatePhotoKnowledgeModel(model);
  assert.equal(result.checks.revocation_and_rollback_available, false);
});

test("protected absence cannot be auto-filled", async () => {
  const model = await baselineModel();
  model.recordsById[model.canary.protectedAbsenceDecisionId].projection.status = "active";
  const result = evaluatePhotoKnowledgeModel(model);
  assert.equal(result.checks.protected_absence_not_auto_filled, false);
});

test("a recollection cannot activate itself", async () => {
  const model = await baselineModel();
  model.recordsById[model.canary.recollectionSourceId].projection = {
    status: "active",
    surfaces: ["/about"]
  };
  const result = evaluatePhotoKnowledgeModel(model);
  assert.equal(result.checks.recollection_does_not_auto_project, false);
});

test("ranked-choice voting cannot become publication authority", async () => {
  const model = await baselineModel();
  model.curatorialConfig.authority.selectionMethod = "ranked-choice voting";
  const result = evaluatePhotoKnowledgeModel(model);
  assert.equal(result.checks.automated_selection_prohibited, false);
});

test("a panel without dissent fails artist-led curation", async () => {
  const model = await baselineModel();
  delete model.recordsById[model.canary.curatorialEvaluationId].dissent;
  const result = evaluatePhotoKnowledgeModel(model);
  assert.equal(result.checks.automated_selection_prohibited, false);
  assert.equal(result.criteria.artist_led_curation, false);
});

test("binding every public photograph defeats selective materialization", async () => {
  const model = await baselineModel();
  const pending = appendPendingPhoto(model);
  pending.knowledgeStatus = "bound";
  pending.wikiId = "asset.photo.auto-generated";
  const result = evaluatePhotoKnowledgeModel(model);
  assert.equal(result.criteria.selective_projection, false);
});

test("a pending photograph cannot receive automated production approval", async () => {
  const model = await baselineModel();
  const pending = appendPendingPhoto(model);
  pending.releaseState.production = "approved";
  const result = evaluatePhotoKnowledgeModel(model);
  assert.equal(result.checks.manifest_wiki_placement_alignment, false);
  assert.equal(result.criteria.selective_projection, false);
  assert.equal(result.passed, false);
});

test("production and indexing approval cannot be automated", async () => {
  const model = await baselineModel();
  model.recordsById[model.canary.placementId].approval.production = "approved";
  model.recordsById[model.canary.placementId].approval.indexing = "approved";
  const result = evaluatePhotoKnowledgeModel(model);
  assert.equal(result.checks.production_and_indexing_human_gated, false);
});

test("the historical social preview release is bound to Jamie's exact visual decision", async () => {
  const model = await baselineModel();
  const result = evaluatePhotoKnowledgeModel(model);
  assert.equal(result.checks.social_preview_release_human_approved, true);
});

test("a fresh technical receipt cannot approve changed social-preview renderer bytes", async () => {
  const model = await baselineModel();
  model.sourceTexts[socialPreviewSourcePath] = model.sourceTexts[
    socialPreviewSourcePath
  ].replace(historicalSelectedRenderSha, "f".repeat(64));
  const result = evaluatePhotoKnowledgeModel(model);
  assert.equal(result.checks.exact_candidate_receipt_current, true);
  assert.equal(result.checks.social_preview_release_human_approved, false);
  assert.equal(result.checks.manifest_wiki_placement_alignment, false);
  assert.equal(result.criteria.placement_coherence, false);
  assert.equal(result.passed, false);
});

test("the actual current renderer remains held by the historical human decision", async () => {
  const model = await baselineModel();
  model.sourceTexts[socialPreviewSourcePath] = loaded.sourceTexts[socialPreviewSourcePath];
  const result = evaluatePhotoKnowledgeModel(model);
  assert.equal(result.checks.exact_candidate_receipt_current, true);
  assert.equal(result.checks.social_preview_release_human_approved, false);
  assert.equal(result.passed, false);
});

for (const [name, source] of [
  ["missing source", undefined],
  ["missing approvedRender contract", "export const composition = {};"],
  ["malformed SHA-256", `approvedRender: {
    width: 1200,
    height: 630,
    contentType: "image/png",
    sha256: "invalid"
  }`],
  ["invalid dimensions", `approvedRender: {
    width: 600,
    height: 630,
    contentType: "image/png",
    sha256: "${historicalSelectedRenderSha}"
  }`],
  ["invalid content type", `approvedRender: {
    width: 1200,
    height: 630,
    contentType: "image/jpeg",
    sha256: "${historicalSelectedRenderSha}"
  }`]
]) {
  test(`social-preview human approval fails closed with ${name}`, async () => {
    const model = await baselineModel();
    if (source === undefined) delete model.sourceTexts[socialPreviewSourcePath];
    else model.sourceTexts[socialPreviewSourcePath] = source;
    const result = evaluatePhotoKnowledgeModel(model);
    assert.equal(result.checks.exact_candidate_receipt_current, true);
    assert.equal(result.checks.social_preview_release_human_approved, false);
    assert.equal(result.passed, false);
  });
}

test("status changes alone cannot approve the social preview release", async () => {
  const model = await baselineModel();
  const socialPhoto = model.publicPhotoManifest.find(
    (item) => item.id === "east-river-social-preview"
  );
  const socialOccurrence = model.recordsById[
    "projection.photo.social-preview.east-river"
  ];
  socialPhoto.releaseState.production = "approved";
  socialPhoto.releaseState.indexing = "approved";
  delete socialPhoto.releaseState.decision;
  socialOccurrence.approval.production = "approved";
  socialOccurrence.approval.indexing = "approved";
  const result = evaluatePhotoKnowledgeModel(model);
  assert.equal(result.checks.social_preview_release_human_approved, false);
});

test("stale candidate evidence fails closed", async () => {
  const model = await baselineModel();
  model.candidateReceipt.candidateFingerprint = "f".repeat(64);
  const result = evaluatePhotoKnowledgeModel(model);
  assert.equal(result.checks.exact_candidate_receipt_current, false);
});

test("a verified binding may carry forward across unrelated candidate-scope additions", async () => {
  const model = await baselineModel();
  model.candidate.fingerprint = "4".repeat(64);
  model.candidate.fileCount += 1;
  attachCarriedForwardReceipt(model);
  const result = evaluatePhotoKnowledgeModel(model);
  assert.equal(result.checks.exact_candidate_receipt_current, true);
  assert.equal(result.diagnostics.receiptState.carriedForward, true);
});

test("changing Hero source invalidates a carried-forward binding receipt", async () => {
  const model = await baselineModel();
  attachCarriedForwardReceipt(model);
  model.sourceTexts["apps/www/src/components/Hero.tsx"] += "\n// changed placement";
  const result = evaluatePhotoKnowledgeModel(model);
  assert.equal(result.checks.exact_candidate_receipt_current, false);
  assert.equal(result.passed, false);
});

test("changing the East River manifest invalidates a carried-forward binding receipt", async () => {
  const model = await baselineModel();
  attachCarriedForwardReceipt(model);
  model.portfolioPhotos.eastRiver.caption = "A changed caption.";
  const result = evaluatePhotoKnowledgeModel(model);
  assert.equal(result.checks.exact_candidate_receipt_current, false);
  assert.equal(result.passed, false);
});

test("the RFC terminology cannot regress to RFP", async () => {
  const model = await baselineModel();
  model.sourceTexts[model.canary.rfcPath] = model.sourceTexts[model.canary.rfcPath].replace(
    "RFC 0003",
    "RFP 0003"
  );
  const result = evaluatePhotoKnowledgeModel(model);
  assert.equal(result.checks.rfc_authority_and_scope_current, false);
  assert.equal(result.passed, false);
});
