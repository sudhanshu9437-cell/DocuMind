import type { Document, DocumentType } from "@documind/shared";

const QUESTIONS: Partial<Record<DocumentType, string[]>> = {
  electricity_bill: ["When is the electricity bill due?", "How much is the electricity bill?"],
  health_insurance: [
    "When does the health insurance end?",
    "What does the health insurance cover?",
  ],
  life_insurance: ["When is the next life insurance premium due?", "What is the sum assured?"],
  vehicle_document: ["Until when is the vehicle document valid?", "What is the vehicle number?"],
  pan_card: ["What is the PAN number?", "What is the date of birth on the PAN card?"],
  aadhaar_card: ["What is the Aadhaar number?", "What is the address on the Aadhaar card?"],
  identity_document: ["When does the ID expire?", "What is the ID number?"],
  marksheet: ["What is the percentage in the marksheet?", "What are the total marks?"],
  warranty: ["When does the warranty end?", "What does the warranty cover?"],
};

/** Questions that fit the documents the user really has. Newest documents come first. */
export function suggestQuestions(documents: Pick<Document, "docType" | "status">[]): string[] {
  const types = new Set(documents.filter((d) => d.status === "ready").map((d) => d.docType));
  const lists = [...types].flatMap((type) => (type && QUESTIONS[type] ? [QUESTIONS[type]] : []));
  // One question about each kind of document before a second one about any of them.
  const mixed = [0, 1].flatMap((i) => lists.flatMap((list) => list[i] ?? []));
  return mixed.length > 0
    ? mixed.slice(0, 4)
    : [documents.length === 1 ? "What is this document about?" : "Which dates are coming up?"];
}
