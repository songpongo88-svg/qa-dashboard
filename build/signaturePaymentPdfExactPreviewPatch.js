export function signaturePaymentPdfExactPreviewPatch() {
  return {
    name: "signature-payment-pdf-exact-approved-layout",
    transform(code, id) {
      if (!id.replace(/\\/g, "/").endsWith("/src/SignatureCenterMockup.tsx")) return null;
      if (!code.includes('section("2. AGENT MONTHLY RANKING & PAYMENT DETAILS")')) return null;

      let next = code;
      next = next.replace("  const left = 13;\n  const right = 197;", "  const left = 15;\n  const right = 195;");

      // Keep the payment summary formal: plain document status, no UI-style badge.
      next = next.replace(
        '{ label: "Document Status", value: sortedDocs.length ? "READY TO EXPORT" : "HOLD", badge: true },',
        '{ label: "Document Status", value: sortedDocs.length ? "READY TO EXPORT" : "HOLD" },'
      );

      const section2Start = next.indexOf('  section("2. AGENT MONTHLY RANKING & PAYMENT DETAILS");');
      const section2End = next.indexOf('  pdf.addPage("a4", "portrait");', section2Start);
      if (section2Start >= 0 && section2End > section2Start) {
        let block = next.slice(section2Start, section2End);

        // Vite may already have stripped TypeScript annotations. Replace only the
        // complete ranking section with valid JS (also valid inside TSX), so this
        // rendering path does not depend on formatting or transpiler order.
        const refCall = block.match(/getMonthlyDocumentRef\(doc,\s*(sourceDocs|referenceDocs)\)/);
        if (!refCall) throw new Error("Payment ranking reference source missing");
        block = `  const currentPaymentDocs = sortedDocs.filter(doc => doc.monthKey === monthKey && !doc.carryOverFrom);
  const retroPaymentDocs = sortedDocs.filter(doc => doc.monthKey !== monthKey || Boolean(doc.carryOverFrom));
  const drawPaymentRanking = (rows, retroactive, title) => {
    const rankingHeaders = retroactive
      ? [["Seq", 9], ["Agent", 39], ["Document Ref.", 31], ["Cases", 12], ["Avg", 13], ["Grade", 11], ["Incentive", 20], ["Period", 21], ["Status", 24]]
      : [["Seq", 9], ["Agent", 43], ["Document Ref.", 31], ["Cases", 12], ["Avg", 13], ["Grade", 11], ["Incentive", 20], ["Status", 41]];
    const rowH = 9;
    const drawRankingHeader = () => {
      let x = left;
      rankingHeaders.forEach(([label, width]) => {
        drawTableCell(x, y, width, 8, label, {
          fill: palePurple, color: purple2, size: label === "Document Ref." ? 10.3 : 11.0,
          bold: true, align: "center", maxLines: 1,
        });
        x += width;
      });
      y += 8;
    };
    drawRankingHeader();
    rows.forEach((doc, index) => {
      if (y + rowH > bottom) {
        ensureSpace(rowH + 18, title + " (CONTINUED)");
        drawRankingHeader();
      }
      const entries = effectiveEntriesForDoc(doc, signatures);
      const agentSigned = getSignedEntry(entries, "Agent");
      const agentWaived = getWaivedEntry(entries, "Agent");
      const incentive = getDocumentIncentive(doc);
      const fill = index % 2 === 0 ? [255, 255, 255] : palePurple2;
      const values = [
        String(index + 1), doc.agentName, getMonthlyDocumentRef(doc, ${refCall[1]}),
        String(doc.caseCount), doc.averageScore.toFixed(2), doc.grade, formatBahtAmount(incentive.cash),
        ...(retroactive ? [doc.monthKey] : []),
      ];
      let x = left;
      values.forEach((value, colIndex) => {
        const width = rankingHeaders[colIndex][1];
        drawTableCell(x, y, width, rowH, value, {
          fill, size: colIndex === 1 ? 10.8 : colIndex === 2 ? 9.8 : 10.5,
          bold: colIndex === 1 || colIndex === 2 || colIndex === 6,
          align: colIndex === 1 ? "left" : "center", maxLines: colIndex === 1 ? 2 : 1,
        });
        x += width;
      });
      const rowStatus = reviewMode ? "Review / " + SIGNATURE_FLOW.filter(role => !getCompletedEntry(entries, role)).length + " pending" : agentWaived ? "Waived - Resigned" : agentSigned ? "Completed" : "Pending";
      drawTableCell(x, y, rankingHeaders[rankingHeaders.length - 1][1], rowH, rowStatus, {
        fill, color: reviewMode ? amber : agentSigned ? green : agentWaived ? amber : muted,
        size: 10.0, bold: true, align: "center", maxLines: 2,
      });
      y += rowH;
    });
    if (!rows.length) {
      drawTableCell(left, y, tableW, rowH, "No current-period payment records", { color: muted, size: 10, align: "center" });
      y += rowH;
    }
  };
  const currentPaymentCash = currentPaymentDocs.reduce((sum, doc) => sum + getDocumentIncentive(doc).cash, 0);
  const retroPaymentCash = retroPaymentDocs.reduce((sum, doc) => sum + getDocumentIncentive(doc).cash, 0);
  const drawPaymentSubtotal = (label, cash) => {
    ensureSpace(9);
    text(label, left + 2, y + 5.6, 10.2, true, purple2);
    text(formatBahtAmount(cash) + " THB", right - 2, y + 5.6, 10.5, true, green, { align: "right" });
    y += 9;
  };
  ensureSpace(27);
  section("2. AGENT MONTHLY RANKING & PAYMENT DETAILS");
  drawPaymentRanking(currentPaymentDocs, false, "2. AGENT MONTHLY RANKING & PAYMENT DETAILS");
  if (retroPaymentDocs.length) {
    drawPaymentSubtotal("Current Period Subtotal", currentPaymentCash);
    y += 3.5;
    ensureSpace(27);
    section("2A. RETROACTIVE INCENTIVE PAYMENT DETAILS");
    drawPaymentRanking(retroPaymentDocs, true, "2A. RETROACTIVE INCENTIVE PAYMENT DETAILS");
    drawPaymentSubtotal("Retroactive Payment Subtotal", retroPaymentCash);
    drawPaymentSubtotal("Grand Total Payment", totalCashAmount);
  }

`;
        next = next.slice(0, section2Start) + block + next.slice(section2End);
      }

      // Remove only the explicit page break immediately before Team Topic Performance.
      next = next.replace(
        /\n\s*pdf\.addPage\("a4",\s*"portrait"\);\s*\n\s*drawHeader\(\);\s*\n\s*(?=section\("3\. TEAM TOPIC PERFORMANCE"\);)/,
        "\n\n  "
      );

      // Add a small visual gap after the Agent table so Section 3 does not feel cramped.
      next = next.replace(
        '  section("3. TEAM TOPIC PERFORMANCE");',
        '  y += 3.5;\n  ensureSpace(10 + 8 + 13.5);\n  section("3. TEAM TOPIC PERFORMANCE");'
      );

      const section3Start = next.indexOf('  section("3. TEAM TOPIC PERFORMANCE");');
      const section3End = next.indexOf('  section("4. PAYMENT CERTIFICATION");', section3Start);
      if (section3Start >= 0 && section3End > section3Start) {
        let block = next.slice(section3Start, section3End);

        block = block.replace(
          /  const topicHeaders: Array<\[string, number\]> = \[[\s\S]*?\n  \];/,
          `  const topicHeaders: Array<[string, number]> = [\n    ["Topic", 9],\n    ["Description", 101],\n    ["Avg Score", 20],\n    ["Max", 15],\n    ["Avg %", 15],\n    ["Status", 20],\n  ];`
        );
        block = block.replace(/  let topicX = (?:left|\d+(?:\.\d+)?);/, "  let topicX = 15;");
        block = block.replace(/    let x = (?:left|\d+(?:\.\d+)?);/g, "    let x = 15;");
        block = block.replace(/    const rowH = \d+(?:\.\d+)?;/, "    const rowH = 10.0;");
        block = block.replace(/Dashboard Status/g, "Status");
        block = block.replace(/size: label === "Status" \? 5\.3 : 6\.0,/g, 'size: label === "Status" ? 6.7 : 7.0,');
        block = block.replace(/size: label === "Status" \? 5\.8 : 6\.0,/g, 'size: label === "Status" ? 6.7 : 7.0,');
        block = block.replace(
          '    const status = avgPct === null ? "-" : avgPct >= 85 ? "Good" : avgPct >= 75 ? "Watch" : "Improve";',
          '    const status = avgPct === null ? "-" : avgPct >= 90 ? "Excellent" : avgPct >= 85 ? "Strong" : avgPct >= 80 ? "Standard" : "Improvement Needed";'
        );

        const descriptionStart = block.indexOf("    const descriptionW = topicHeaders[1][1];");
        const descriptionEndMarker = "    x += descriptionW;";
        const descriptionEnd = block.indexOf(descriptionEndMarker, descriptionStart);
        if (descriptionStart >= 0 && descriptionEnd > descriptionStart) {
          const compactDescription = `    const descriptionW = topicHeaders[1][1];\n    const topicLabel = splitTopicTitle(topic.title);\n    const combinedTopicTitle = topicLabel.secondary\n      ? topicLabel.primary + " (" + topicLabel.secondary + ")"\n      : topicLabel.primary;\n    drawTableCell(x, y, descriptionW, rowH, combinedTopicTitle, {\n      fill,\n      size: 6.7,\n      bold: true,\n      align: "left",\n      maxLines: 1,\n    });\n    x += descriptionW;`;
          block = block.slice(0, descriptionStart) + compactDescription + block.slice(descriptionEnd + descriptionEndMarker.length);
        }

        // Increase metric font sizes slightly.
        block = block.replace(/size: 6\.1,/g, "size: 6.9,");

        const renderStart = block.indexOf("    const statusWCell = topicHeaders[5][1];");
        const renderEnd = block.indexOf("    y += rowH;", renderStart);
        if (renderStart >= 0 && renderEnd > renderStart) {
          const plainStatus = `    const statusWCell = topicHeaders[5][1];\n    drawTableCell(x, y, statusWCell, rowH, "", { fill, align: "center" });\n    if (status === "Improvement Needed") {\n      text("Improvement Needed", x + statusWCell / 2, y + 6.1, 5.4, false, black, { align: "center" });\n    } else {\n      text(status, x + statusWCell / 2, y + 6.1, 6.4, false, status === "-" ? muted : black, { align: "center" });\n    }\n`;
          block = block.slice(0, renderStart) + plainStatus + block.slice(renderEnd);
        }
        next = next.slice(0, section3Start) + block + next.slice(section3End);
      }

      // Increase certification text readability without changing its structure.
      next = next.replace('  section("4. PAYMENT CERTIFICATION");', '  ensureSpace(31);\n  section("4. PAYMENT CERTIFICATION");');
      const section4Start = next.indexOf('  section("4. PAYMENT CERTIFICATION");');
      const authStartForSection4 = next.indexOf('  section("5. AUTHORIZATION & SIGNATURE");', section4Start);
      const footerStartForSection4 = next.indexOf("  const totalPages = pdf.getNumberOfPages();", section4Start);
      const section4End = authStartForSection4 >= 0 ? authStartForSection4 : footerStartForSection4;
      if (section4Start >= 0 && section4End > section4Start) {
        let block = next.slice(section4Start, section4End);
        block = block.replace(/text\(item\.label, x, y \+ 3\.8, 6\.1,/g, "text(item.label, x, y + 3.8, 7.0,");
        block = block.replace(/text\(item\.value, x, y \+ 9\.2, 8\.2,/g, "text(item.value, x, y + 9.2, 9.2,");
        block = block.replace(/text\("Certification", left, y \+ 5\.2, 6\.2,/g, 'text("Certification", left, y + 5.2, 7.0,');
        block = block.replace(/text\("Monthly QA incentive payment summary prepared for payment processing\."[^\n]*6\.8,/g, (match) => match.replace("6.8", "7.6"));
        next = next.slice(0, section4Start) + block + next.slice(section4End);
      }

      const authStart = next.indexOf('  section("5. AUTHORIZATION & SIGNATURE");');
      const footerStart = next.indexOf("  const totalPages = pdf.getNumberOfPages();", authStart);
      if (authStart >= 0 && footerStart > authStart) {
        next = next.slice(0, authStart) + next.slice(footerStart);
      }

      next = next.replace('  savePdfFile(pdf, fileName);\n  return fileName;', '  downloadBlob(pdf.output("blob"), fileName);\n  return fileName;');
      next = next.replace(
        /      console\.error\("Generate payment PDF failed", error\);\n      setPaymentMessage\(error instanceof Error \? `Generate PDF failed: \$\{error\.message\}` : "Generate PDF failed"\);/,
        `      console.error("Generate payment PDF failed", error);\n      const paymentPdfError = error instanceof Error ? error.message : "Unknown PDF error";\n      setPaymentMessage("Generate PDF failed: " + paymentPdfError);\n      window.alert("Monthly Payment PDF failed: " + paymentPdfError);`
      );

      next = next.replace('{ label: "Eligible Agents", value: sortedDocs.length }', '{ label: sortedDocs.some(doc => doc.monthKey !== monthKey || doc.carryOverFrom) ? "Eligible Payment Records" : "Eligible Agents", value: sortedDocs.length }');
      next = next.replace('{ label: "Total Eligible Agents", value: sortedDocs.length }', '{ label: sortedDocs.some(doc => doc.monthKey !== monthKey || doc.carryOverFrom) ? "Total Eligible Records" : "Total Eligible Agents", value: sortedDocs.length }');
      return { code: next, map: null };
    },
  };
}
