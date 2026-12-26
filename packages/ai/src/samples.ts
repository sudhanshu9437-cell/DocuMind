import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import sharp from "sharp";
import { renderPageAsImage } from "unpdf";

/** Made-up documents with known answers, for tests, demos and the first evaluation run. */
export interface Sample {
  name: string;
  docType: string;
  lines: string[];
  expected: Record<string, string>;
}

export const SAMPLES: Sample[] = [
  {
    name: "electricity-bill",
    docType: "electricity_bill",
    lines: [
      "ELECTRICITY BILL",
      "Supplier: Utkal Sample Power Distribution",
      "Consumer Number: 4012 3344 4821",
      "Bill Date: 28/12/2026",
      "Billing Period: Nov 2026 to Dec 2026",
      "Units Consumed: 214 kWh",
      "Amount Due: Rs. 1,486.00",
      "Due Date: 15/01/2027",
      "A late fee applies after the due date.",
    ],
    expected: {
      provider: "Utkal Sample Power Distribution",
      consumer_number: "•••• 4821",
      bill_date: "2026-12-28",
      billing_period: "Nov 2026 to Dec 2026",
      units_consumed: "214 kWh",
      amount_due: "1486",
      due_date: "2027-01-15",
    },
  },
  {
    name: "health-insurance",
    docType: "health_insurance",
    lines: [
      "HEALTH INSURANCE POLICY SCHEDULE",
      "Insurer: Sample Health Assurance Ltd",
      "Policy Number: SH/2026/00987654",
      "Insured Persons: Ramesh Sahoo, Sita Sahoo",
      "Sum Insured: Rs. 5,00,000",
      "Premium: Rs. 18,450.00",
      "Start Date: 01 Apr 2026",
      "Expiry Date: 31 Mar 2027",
      "Aadhaar: 2345 6789 0123",
      "Cashless hospitalisation is available at network hospitals.",
      "Pre-existing diseases are covered after a waiting period of 36 months.",
      "Room rent is limited to Rs. 5,000 per day.",
    ],
    expected: {
      insurer: "Sample Health Assurance Ltd",
      policy_number: "•••• 7654",
      insured_persons: "Ramesh Sahoo, Sita Sahoo",
      sum_insured: "500000",
      premium: "18450",
      start_date: "2026-04-01",
      expiry_date: "2027-03-31",
    },
  },
  {
    name: "life-insurance",
    docType: "life_insurance",
    lines: [
      "LIFE INSURANCE PREMIUM NOTICE",
      "Insurer: Sample Life Corporation",
      "Policy No: 556677889",
      "Sum Assured: Rs. 10,00,000",
      "Premium Amount: Rs. 6,120",
      "Mode of Payment: Quarterly",
      "Next Premium Due Date: 10-02-2027",
      "Date of Maturity: 10-02-2041",
    ],
    expected: {
      insurer: "Sample Life Corporation",
      policy_number: "•••• 7889",
      premium_amount: "6120",
      premium_frequency: "Quarterly",
      next_premium_due_date: "2027-02-10",
      maturity_date: "2041-02-10",
    },
  },
  {
    name: "puc-certificate",
    docType: "vehicle_document",
    lines: [
      "POLLUTION UNDER CONTROL CERTIFICATE",
      "Vehicle Number: OD 02 AB 1234",
      "Certificate Type: PUC Certificate",
      "Issued By: Sample Testing Station, Bhubaneswar",
      "Valid From: 05/09/2026",
      "Valid Until: 04/03/2027",
    ],
    expected: {
      vehicle_number: "OD 02 AB 1234",
      document_kind: "PUC Certificate",
      issuer: "Sample Testing Station, Bhubaneswar",
      valid_from: "2026-09-05",
      valid_until: "2027-03-04",
    },
  },
  {
    name: "warranty-card",
    docType: "warranty",
    lines: [
      "WARRANTY CARD",
      "Product: Front Load Washing Machine 7 kg",
      "Brand: SampleWash",
      "Date of Purchase: 20 October 2026",
      "Warranty Ends On: 19 October 2028",
      "Seller: City Electronics, Cuttack",
      "Invoice Number: CE-10442",
      "Serial Number: SW7K-778812",
    ],
    expected: {
      product: "Front Load Washing Machine 7 kg",
      brand: "SampleWash",
      purchase_date: "2026-10-20",
      warranty_end_date: "2028-10-19",
      seller: "City Electronics, Cuttack",
      invoice_number: "CE-10442",
    },
  },
  {
    name: "school-fee-notice",
    docType: "other",
    lines: [
      "Sample Public School, Fee Notice",
      "Dear Parent, the second term fee is now payable.",
      "Fee: Rs. 12,500",
      "Last date: 25/01/2027",
    ],
    expected: { date_1: "2027-01-25", amount_1: "12500" },
  },
  {
    name: "pan-card",
    docType: "pan_card",
    lines: [
      "INCOME TAX DEPARTMENT",
      "Permanent Account Number: ABCPS1234F",
      "Name: ASHA SAMPLE",
      "Father's Name: RAVI SAMPLE",
      "Date of Birth: 05/06/1998",
    ],
    expected: {
      name: "ASHA SAMPLE",
      fathers_name: "RAVI SAMPLE",
      date_of_birth: "1998-06-05",
      pan_number: "•••• 234F",
    },
  },
  {
    name: "aadhaar-card",
    docType: "aadhaar_card",
    lines: [
      "UNIQUE IDENTIFICATION AUTHORITY OF INDIA",
      "Name: RAVI SAMPLE",
      "DOB: 11/02/1968",
      "Gender: MALE",
      "Aadhaar Number: 2345 6789 0124",
    ],
    expected: {
      name: "RAVI SAMPLE",
      date_of_birth: "1968-02-11",
      gender: "MALE",
      aadhaar_number: "•••• 0124",
    },
  },
  {
    name: "marksheet",
    docType: "marksheet",
    lines: [
      "STATEMENT OF MARKS",
      "Board: Sample Board of Secondary Education",
      "Student Name: ASHA SAMPLE",
      "Roll Number: 104AB0217",
      "Total Marks: 512 / 600",
      "Percentage: 85.33",
      "Result: PASS, FIRST DIVISION",
    ],
    expected: {
      board: "Sample Board of Secondary Education",
      name: "ASHA SAMPLE",
      roll_number: "104AB0217",
      total_marks: "512 / 600",
      percentage: "85.33",
      result: "PASS, FIRST DIVISION",
    },
  },
];

export async function samplePdf(lines: string[], pages = 1): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  for (let p = 0; p < pages; p++) {
    const page = pdf.addPage([595, 842]);
    if (p > 0) continue;
    lines.forEach((line, i) =>
      page.drawText(line, {
        x: 56,
        y: 770 - i * 30,
        size: i === 0 ? 18 : 12,
        font: i === 0 ? bold : font,
        color: rgb(0.1, 0.1, 0.1),
      }),
    );
    page.drawText("Sample document. Not real.", { x: 56, y: 40, size: 9, font });
  }
  return pdf.save();
}

/** The same document as a slightly tilted, noisy phone photo. */
export async function samplePhoto(lines: string[]): Promise<Uint8Array> {
  const png = await renderPageAsImage(await samplePdf(lines), 1, {
    canvasImport: () => import("@napi-rs/canvas"),
    scale: 2.2,
  });
  return sharp(Buffer.from(png))
    .rotate(0.8, { background: "#d8d4cc" })
    .modulate({ brightness: 0.92 })
    .blur(0.6)
    .jpeg({ quality: 70 })
    .toBuffer();
}
