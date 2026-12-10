/* ==========================================================================
   FindIt AI – The Lost & Found Detective
   Firebase Email/Password Authentication & Cloud Firestore Edition
   Functional Multi-Agent Architecture:
     1. MatchingAgent
     2. VerificationAgent
     3. NotificationRecoveryAgent
   ========================================================================== */
(function (global) {
  'use strict';

  const CATEGORIES = [
    'ID Cards',
    'Books and Notebooks',
    'Bags',
    'Wallets',
    'Mobile Accessories',
    'Electronic Devices',
    'Water Bottles',
    'Keys',
    'Clothing',
    'Other'
  ];

  const RECOVERY_STAGES = [
    'Report Submitted',
    'Searching for Matches',
    'Potential Match Found',
    'Ownership Verification Pending',
    'Administrator Review',
    'Ready for Collection',
    'Successfully Returned'
  ];

  const VERIFICATION_STATUSES = {
    NOT_STARTED: 'Verification Not Started',
    PENDING: 'Verification Pending',
    SUBMITTED: 'Answers Submitted',
    PASSED: 'Verification Passed',
    FAILED: 'Verification Failed',
    MANUAL_REVIEW: 'Manual Review Required'
  };

  // ==================== Utilities ====================
  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function formatDateTime(iso) {
    if (!iso) return '—';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return String(iso);
    return d.toLocaleString(undefined, {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    });
  }

  function tokenize(text) {
    const stopWords = new Set([
      'the', 'a', 'an', 'in', 'on', 'at', 'near', 'with', 'and', 'or', 'of',
      'for', 'to', 'is', 'was', 'it', 'its', 'my', 'very', 'some', 'small',
      'large', 'color', 'colour', 'item', 'lost', 'found', 'inside', 'outside'
    ]);
    const synonyms = {
      flask: 'bottle',
      thermos: 'bottle',
      sipper: 'bottle',
      earbuds: 'earphones',
      headset: 'earphones',
      headphones: 'earphones',
      airpods: 'earphones',
      buds: 'earphones',
      diary: 'notebook',
      register: 'notebook',
      book: 'notebook',
      backpack: 'bag',
      rucksack: 'bag',
      handbag: 'bag',
      pouch: 'bag',
      purse: 'wallet',
      navy: 'blue',
      skyblue: 'blue',
      charcoal: 'black',
      grey: 'gray'
    };
    return String(text || '')
      .toLowerCase()
      .replace(/[^a-z0-9\s-]/g, ' ')
      .split(/\s+/)
      .filter((t) => t.length > 1 && !stopWords.has(t))
      .map((t) => synonyms[t] || t);
  }

  function containsSensitivePII(text) {
    const val = String(text || '');
    const phonePattern = /(?:\+?\d{1,3}[\s-]?)?\b\d{10}\b/;
    const aadhaarOrIdPattern = /\b\d{4}[\s-]?\d{4}[\s-]?\d{4}\b/;
    const emailPattern = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i;
    return phonePattern.test(val) || aadhaarOrIdPattern.test(val) || emailPattern.test(val);
  }

  function generateUniqueId(prefix) {
    const timePart = Date.now().toString(36).toUpperCase().slice(-5);
    const randPart = Math.floor(100 + Math.random() * 900);
    return `${prefix}-${timePart}-${randPart}`;
  }

  function friendlyAuthError(err) {
    const code = err?.code || '';
    const map = {
      'auth/email-already-in-use': 'An account with this email already exists.',
      'auth/invalid-email': 'Please enter a valid email address.',
      'auth/weak-password': 'Password should be at least 6 characters.',
      'auth/invalid-credential': 'Incorrect email or password.',
      'auth/user-not-found': 'No account found with this email.',
      'auth/wrong-password': 'Incorrect password.',
      'auth/operation-not-allowed': 'Email/Password sign-in is not enabled in Firebase Console (Authentication -> Sign-in method).',
      'auth/network-request-failed': 'Network error connecting to Firebase. Check your internet connection.'
    };
    return map[code] || err?.message || 'Authentication error occurred.';
  }

  // ==================== Agent 1: Matching Agent ====================
  const MatchingAgent = {
    WEIGHTS: {
      category: 25,
      colour: 20,
      brand: 15,
      description: 15,
      location: 15,
      datetime: 10
    },

    RELATED_CATEGORIES: {
      'Mobile Accessories': ['Electronic Devices'],
      'Electronic Devices': ['Mobile Accessories'],
      'Bags': ['Wallets'],
      'Wallets': ['Bags', 'ID Cards'],
      'ID Cards': ['Wallets']
    },

    scorePair(lost, found) {
      const breakdown = [];
      const reasons = [];
      const differences = [];
      const missingFields = [];

      let availableWeight = 0;
      let earnedScore = 0;

      // 1. Category (25%)
      const catW = this.WEIGHTS.category;
      availableWeight += catW;
      if (lost.category && found.category) {
        if (lost.category.toLowerCase() === found.category.toLowerCase()) {
          earnedScore += catW;
          breakdown.push({ criterion: 'Category', weight: catW, earned: catW, status: 'matched', detail: lost.category });
          reasons.push(`Same category (${lost.category})`);
        } else if ((this.RELATED_CATEGORIES[lost.category] || []).includes(found.category)) {
          const partial = 12;
          earnedScore += partial;
          breakdown.push({ criterion: 'Category', weight: catW, earned: partial, status: 'partial', detail: `${lost.category} ~ ${found.category}` });
          reasons.push(`Related category (${lost.category} & ${found.category})`);
        } else {
          breakdown.push({ criterion: 'Category', weight: catW, earned: 0, status: 'mismatch', detail: `${lost.category} vs ${found.category}` });
          differences.push(`Different categories (${lost.category} vs ${found.category})`);
        }
      }

      // 2. Colour (20%)
      const colW = this.WEIGHTS.colour;
      availableWeight += colW;
      const lostCol = (lost.colour || '').trim().toLowerCase();
      const foundCol = (found.colour || '').trim().toLowerCase();
      if (!lostCol || !foundCol) {
        availableWeight -= colW;
        missingFields.push('Colour');
        breakdown.push({ criterion: 'Colour', weight: colW, earned: 0, status: 'missing', detail: 'Missing on one report' });
      } else if (lostCol === foundCol) {
        earnedScore += colW;
        breakdown.push({ criterion: 'Colour', weight: colW, earned: colW, status: 'matched', detail: found.colour });
        reasons.push(`Colour matches (${found.colour})`);
      } else if (lostCol.includes(foundCol) || foundCol.includes(lostCol) || tokenize(lostCol).some((t) => tokenize(foundCol).includes(t))) {
        const partial = 14;
        earnedScore += partial;
        breakdown.push({ criterion: 'Colour', weight: colW, earned: partial, status: 'partial', detail: `${lost.colour} ~ ${found.colour}` });
        reasons.push(`Similar colour (${lost.colour} & ${found.colour})`);
      } else {
        breakdown.push({ criterion: 'Colour', weight: colW, earned: 0, status: 'mismatch', detail: `${lost.colour} vs ${found.colour}` });
        differences.push(`Colour differs (${lost.colour} vs ${found.colour})`);
      }

      // 3. Brand (15%) - normalized if missing on either side
      const brandW = this.WEIGHTS.brand;
      const lostBrand = (lost.brand || '').trim().toLowerCase();
      const foundBrand = (found.brand || '').trim().toLowerCase();
      if (!lostBrand || !foundBrand) {
        missingFields.push('Brand');
        breakdown.push({ criterion: 'Brand', weight: brandW, earned: 0, status: 'missing', detail: 'Not specified on both reports (excluded from denominator)' });
      } else {
        availableWeight += brandW;
        if (lostBrand === foundBrand) {
          earnedScore += brandW;
          breakdown.push({ criterion: 'Brand', weight: brandW, earned: brandW, status: 'matched', detail: found.brand });
          reasons.push(`Brand matches (${found.brand})`);
        } else if (lostBrand.includes(foundBrand) || foundBrand.includes(lostBrand)) {
          const partial = 10;
          earnedScore += partial;
          breakdown.push({ criterion: 'Brand', weight: brandW, earned: partial, status: 'partial', detail: `${lost.brand} ~ ${found.brand}` });
          reasons.push(`Partial brand match (${lost.brand} / ${found.brand})`);
        } else {
          breakdown.push({ criterion: 'Brand', weight: brandW, earned: 0, status: 'mismatch', detail: `${lost.brand} vs ${found.brand}` });
          differences.push(`Different brands (${lost.brand} vs ${found.brand})`);
        }
      }

      // 4. Name & Description similarity (15%)
      const descW = this.WEIGHTS.description;
      availableWeight += descW;
      const lostTokens = new Set(tokenize(`${lost.itemName} ${lost.description}`));
      const foundTokens = new Set(tokenize(`${found.itemName} ${found.description}`));
      const sharedTokens = [...lostTokens].filter((t) => foundTokens.has(t));
      const unionSize = new Set([...lostTokens, ...foundTokens]).size || 1;
      const overlapRatio = sharedTokens.length / Math.min(lostTokens.size || 1, foundTokens.size || 1);
      const jaccard = sharedTokens.length / unionSize;
      const descEarned = Math.round(descW * Math.min(1, overlapRatio * 0.75 + jaccard * 0.45));
      earnedScore += descEarned;
      if (sharedTokens.length) {
        breakdown.push({ criterion: 'Name & Description', weight: descW, earned: descEarned, status: descEarned >= 10 ? 'matched' : 'partial', detail: `Shared terms: ${sharedTokens.slice(0, 5).join(', ')}` });
        reasons.push(`Shared description keywords (${sharedTokens.slice(0, 4).join(', ')})`);
      } else {
        breakdown.push({ criterion: 'Name & Description', weight: descW, earned: 0, status: 'mismatch', detail: 'No overlapping descriptive keywords' });
        differences.push('Item name/description wording differs');
      }

      // 5. Location proximity (15%)
      const locW = this.WEIGHTS.location;
      availableWeight += locW;
      const lostLoc = (lost.location || '').trim().toLowerCase();
      const foundLoc = (found.location || '').trim().toLowerCase();
      const lostLocTokens = tokenize(lostLoc);
      const foundLocTokens = tokenize(foundLoc);
      const locShared = lostLocTokens.filter((t) => foundLocTokens.includes(t));
      if (lostLoc && foundLoc && lostLoc === foundLoc) {
        earnedScore += locW;
        breakdown.push({ criterion: 'Location', weight: locW, earned: locW, status: 'matched', detail: found.location });
        reasons.push(`Exact location match (${found.location})`);
      } else if (lostLoc && foundLoc && (lostLoc.includes(foundLoc) || foundLoc.includes(lostLoc) || locShared.length > 0)) {
        const partial = 13;
        earnedScore += partial;
        breakdown.push({ criterion: 'Location', weight: locW, earned: partial, status: 'partial', detail: `${lost.location} ~ ${found.location}` });
        reasons.push(`Nearby location (${lost.location} & ${found.location})`);
      } else {
        breakdown.push({ criterion: 'Location', weight: locW, earned: 0, status: 'mismatch', detail: `${lost.location} vs ${found.location}` });
        differences.push(`Different locations (${lost.location} vs ${found.location})`);
      }

      // 6. Date/time proximity (10%)
      const dtW = this.WEIGHTS.datetime;
      availableWeight += dtW;
      const dLost = new Date(lost.date);
      const dFound = new Date(found.date);
      if (Number.isNaN(dLost.getTime()) || Number.isNaN(dFound.getTime())) {
        availableWeight -= dtW;
        missingFields.push('Date/Time');
        breakdown.push({ criterion: 'Date & Time', weight: dtW, earned: 0, status: 'missing', detail: 'Date missing' });
      } else {
        const diffDays = (dFound - dLost) / (1000 * 60 * 60 * 24);
        if (diffDays >= 0 && diffDays <= 1) {
          earnedScore += dtW;
          breakdown.push({ criterion: 'Date & Time', weight: dtW, earned: dtW, status: 'matched', detail: 'Same day / within 24 hours' });
          reasons.push(`Date aligns (${lost.date} / ${found.date})`);
        } else if (diffDays > 1 && diffDays <= 4) {
          earnedScore += 7;
          breakdown.push({ criterion: 'Date & Time', weight: dtW, earned: 7, status: 'partial', detail: `${Math.round(diffDays)} days apart` });
          reasons.push(`Found ${Math.round(diffDays)} days after lost date`);
        } else if (diffDays > 4 && diffDays <= 10) {
          earnedScore += 4;
          breakdown.push({ criterion: 'Date & Time', weight: dtW, earned: 4, status: 'partial', detail: `${Math.round(diffDays)} days apart` });
        } else if (diffDays < 0 && diffDays >= -1) {
          earnedScore += 3;
          breakdown.push({ criterion: 'Date & Time', weight: dtW, earned: 3, status: 'partial', detail: 'Found date 1 day earlier' });
          differences.push(`Found date (${found.date}) is before lost date (${lost.date})`);
        } else {
          breakdown.push({ criterion: 'Date & Time', weight: dtW, earned: 0, status: 'mismatch', detail: `${lost.date} vs ${found.date}` });
          differences.push(`Date gap (${lost.date} vs ${found.date})`);
        }
      }

      const normalizedScore = availableWeight > 0 ? Math.round((earnedScore / availableWeight) * 100) : 0;

      return {
        score: normalizedScore,
        earnedScore,
        availableWeight,
        breakdown,
        reasons,
        differences,
        missingFields,
        imageAnalysis: {
          available: false,
          label: 'Image Analysis Unavailable (No Gemini Vision Backend Connected — Rule-Based Structured Matching Used)'
        },
        isProofOfOwnership: false
      };
    },

    buildMatchObject(lost, found, matchId, overrides = {}) {
      const evaluation = this.scorePair(lost, found);
      return {
        id: matchId,
        lostReportId: lost.id,
        foundReportId: found.id,
        lostOwnerId: lost.userId || '',
        foundOwnerId: found.userId || '',
        itemSummary: `${lost.itemName} (${lost.category})`,
        score: evaluation.score,
        earnedScore: evaluation.earnedScore,
        availableWeight: evaluation.availableWeight,
        breakdown: evaluation.breakdown,
        reasons: evaluation.reasons,
        differences: evaluation.differences,
        missingFields: evaluation.missingFields,
        imageAnalysis: evaluation.imageAnalysis,
        isProofOfOwnership: false,
        verificationStatus: overrides.verificationStatus || VERIFICATION_STATUSES.NOT_STARTED,
        questions: overrides.questions || [],
        claimantId: overrides.claimantId || null,
        claimantName: overrides.claimantName || null,
        verificationSummary: overrides.verificationSummary || '',
        adminDecision: overrides.adminDecision || 'pending',
        adminNote: overrides.adminNote || '',
        finderHandoverStatus: overrides.finderHandoverStatus || 'Not Requested',
        isDemo: Boolean(overrides.isDemo),
        createdAt: overrides.createdAt || new Date().toISOString()
      };
    },

    async runForReport(state, newReport) {
      const oppositeType = newReport.type === 'lost' ? 'found' : 'lost';
      const candidates = state.reports.filter(
        (r) => r.type === oppositeType && !r.withdrawn && r.stage !== 'Successfully Returned'
      );

      const createdMatches = [];
      for (const other of candidates) {
        const lost = newReport.type === 'lost' ? newReport : other;
        const found = newReport.type === 'found' ? newReport : other;
        const evaluation = this.scorePair(lost, found);
        const catEntry = evaluation.breakdown.find((b) => b.criterion === 'Category');
        const catOk = catEntry && catEntry.status !== 'mismatch';

        if (evaluation.score >= 55 && (catOk || evaluation.score >= 70)) {
          const existing = state.matches.find(
            (m) => m.lostReportId === lost.id && m.foundReportId === found.id
          );
          if (existing) {
            await FirebaseStore.updateMatch(existing.id, {
              score: evaluation.score,
              breakdown: evaluation.breakdown,
              reasons: evaluation.reasons,
              differences: evaluation.differences,
              missingFields: evaluation.missingFields
            });
            continue;
          }

          const matchId = generateUniqueId('MATCH');
          const questions = VerificationAgent.generateQuestions(lost);
          const matchObj = this.buildMatchObject(lost, found, matchId, {
            verificationStatus: VERIFICATION_STATUSES.PENDING,
            questions,
            isDemo: Boolean(lost.isDemo && found.isDemo)
          });
          await FirebaseStore.saveMatch(matchObj);
          createdMatches.push({ match: matchObj, lost, found });
        }
      }

      if (createdMatches.length > 0) {
        await FirebaseStore.logAgent(
          'Matching Agent',
          'Potential Matches Identified',
          `Report ${newReport.id} matched with ${createdMatches.length} candidate(s): ${createdMatches.map((c) => `${c.match.id} (${c.match.score}%)`).join(', ')}. Forwarded to Verification Agent.`
        );
        for (const { match, lost, found } of createdMatches) {
          await VerificationAgent.onMatchReceived(match, lost, found);
          await NotificationRecoveryAgent.onMatchCreated(newReport, match, lost, found);
        }
      } else {
        await FirebaseStore.logAgent(
          'Matching Agent',
          'Inventory Scan Completed',
          `Scanned ${candidates.length} ${oppositeType} report(s) for ${newReport.id}. No match reached the 55% threshold yet.`
        );
      }

      return createdMatches;
    }
  };

  // ==================== Agent 2: Ownership Verification Agent ====================
  const VerificationAgent = {
    generateQuestions(lostReport) {
      const questions = [
        'Describe any unique sticker, engraving, scratch, handwriting, or physical mark that helps identify this item.',
        'Mention any attached accessory, internal content, or distinctive detail only the owner would know.'
      ];
      if (lostReport && !lostReport.brand) {
        questions.push('If the item has a visible brand or label, please state it.');
      }
      return questions;
    },

    async onMatchReceived(match, lost, found) {
      await FirebaseStore.logAgent(
        'Ownership Verification Agent',
        'Verification Questions Prepared',
        `Prepared ${match.questions.length} private verification questions for ${match.id} (${lost.id} <-> ${found.id}) without exposing owner clues.`
      );
    },

    evaluateCluesAgainstText(identifyingInfo, brand, answers) {
      if (!identifyingInfo) {
        return {
          status: VERIFICATION_STATUSES.MANUAL_REVIEW,
          summary: 'Direct claim on found item without linked lost-report private clues. Sent to Administrator for manual review.'
        };
      }
      const clueTokens = [...new Set(tokenize(`${identifyingInfo} ${brand || ''}`))];
      const answerTokens = new Set(tokenize((answers || []).join(' ')));
      const matchedTokens = clueTokens.filter((t) => answerTokens.has(t));
      const ratio = clueTokens.length > 0 ? matchedTokens.length / clueTokens.length : 0;

      if (ratio >= 0.5 && matchedTokens.length >= 2) {
        return {
          status: VERIFICATION_STATUSES.PASSED,
          summary: `Verification Passed (${Math.round(ratio * 100)}% private clue alignment). Mandatory Administrator approval still required before handover.`
        };
      }
      if (ratio >= 0.2 || matchedTokens.length >= 1) {
        return {
          status: VERIFICATION_STATUSES.MANUAL_REVIEW,
          summary: `Uncertain match (${Math.round(ratio * 100)}% clue overlap). Routed to Administrator for manual verification.`
        };
      }
      return {
        status: VERIFICATION_STATUSES.FAILED,
        summary: 'Submitted details did not align closely with private owner clues. Sent to Administrator record for review/rejection.'
      };
    },

    async evaluateSubmission(state, match, claimantUser, answers) {
      const lost = state.reports.find((r) => r.id === match.lostReportId);
      const found = state.reports.find((r) => r.id === match.foundReportId);
      const cleanAnswers = answers.map((a) => String(a || '').trim());

      // Private clues are only available if the claimant owns the lost report (or is admin).
      // Otherwise, route cleanly to Manual Review Required for Administrator comparison.
      const privateLost = lost ? state.privateReportsById[lost.id] : null;
      const evaluation = privateLost
        ? this.evaluateCluesAgainstText(privateLost.identifyingInfo, lost?.brand, cleanAnswers)
        : {
            status: VERIFICATION_STATUSES.MANUAL_REVIEW,
            summary: 'Verification answers submitted securely and routed to Administrator for private comparison.'
          };

      const verificationDoc = {
        matchId: match.id,
        lostReportId: match.lostReportId || '',
        foundReportId: match.foundReportId || '',
        claimantId: claimantUser.uid,
        claimantName: claimantUser.name,
        claimantAnswers: cleanAnswers,
        verificationStatus: evaluation.status,
        verificationSummary: evaluation.summary,
        evaluatedAt: new Date().toISOString()
      };

      await FirebaseStore.saveVerification(verificationDoc);
      const matchUpdates = {
        claimantId: claimantUser.uid,
        claimantName: claimantUser.name,
        verificationStatus: evaluation.status,
        verificationSummary: evaluation.summary,
        adminDecision: 'pending'
      };
      await FirebaseStore.updateMatch(match.id, matchUpdates);
      Object.assign(match, matchUpdates);

      await FirebaseStore.logAgent(
        'Ownership Verification Agent',
        `Evaluated Claim (${evaluation.status})`,
        `Match ${match.id} submitted by ${claimantUser.name}. Result: ${evaluation.status}. Routed to Notification & Recovery Agent and Administrator.`
      );

      await NotificationRecoveryAgent.onVerificationSubmitted(match, lost, found, claimantUser, evaluation.status);
      return evaluation;
    }
  };

  // ==================== Agent 3: Notification & Recovery Agent ====================
  const NotificationRecoveryAgent = {
    async pushNotification({ userId = '', recipientRole = '', title, message, reportId = '', matchId = '' }) {
      if (!userId && !recipientRole) return;
      const id = generateUniqueId('NOTIF');
      await FirebaseStore.saveNotification({
        id,
        userId,
        recipientRole,
        title,
        message,
        reportId,
        matchId,
        createdAt: new Date().toISOString(),
        read: false
      });
    },

    async advanceReportStage(report, newStage, actor, note) {
      if (!report) return;
      const history = Array.isArray(report.history) ? [...report.history] : [];
      history.push({
        at: new Date().toISOString(),
        stage: newStage,
        actor,
        note
      });
      await FirebaseStore.updatePublicReport(report.id, { stage: newStage, history });
    },

    async onMatchCreated(triggerReport, match, lost, found) {
      // Only update the report owned by the current user to respect strict Firestore Security Rules
      if (triggerReport && (triggerReport.id === lost.id || triggerReport.id === found.id)) {
        const peerId = triggerReport.id === lost.id ? found.id : lost.id;
        await this.advanceReportStage(triggerReport, 'Potential Match Found', 'Notification & Recovery Agent', `Matched with ${peerId} (${match.score}%).`);
      }

      await this.pushNotification({
        userId: lost.userId,
        title: `Potential Match Found (${match.score}%)`,
        message: `Your lost report ${lost.id} (${lost.itemName}) matched with found report ${found.id}. Ownership verification is required.`,
        reportId: lost.id,
        matchId: match.id
      });

      await this.pushNotification({
        userId: found.userId,
        title: `Possible Owner Identified for ${found.id}`,
        message: `A potential match (${match.id}) was found for ${found.itemName}. Keep item safe pending verification and admin coordination.`,
        reportId: found.id,
        matchId: match.id
      });

      await this.pushNotification({
        recipientRole: 'admin',
        title: `New Potential Match: ${match.id}`,
        message: `${lost.itemName} (${lost.id}) matched with ${found.id} at ${match.score}%.`,
        reportId: lost.id,
        matchId: match.id
      });
    },

    async onVerificationSubmitted(match, lost, found, claimantUser, status) {
      if (lost && lost.userId === claimantUser.uid) {
        await this.advanceReportStage(lost, 'Administrator Review', 'Notification & Recovery Agent', `Verification status: ${status}.`);
      }

      await this.pushNotification({
        userId: claimantUser.uid,
        title: `Verification Submitted (${status})`,
        message: `Your verification answers for ${match.itemSummary} (${match.id}) have been recorded and sent to an Administrator for final review.`,
        reportId: lost ? lost.id : found?.id,
        matchId: match.id
      });

      await this.pushNotification({
        recipientRole: 'admin',
        title: `Verification Ready for Review: ${match.id}`,
        message: `${claimantUser.name} submitted verification (${status}). Approve or reject claim in Admin Dashboard.`,
        reportId: lost ? lost.id : found?.id,
        matchId: match.id
      });
    },

    async onAdminDecision(state, match, decision, note, adminUser) {
      const lost = state.reports.find((r) => r.id === match.lostReportId);
      const found = state.reports.find((r) => r.id === match.foundReportId);

      if (decision === 'approved') {
        await FirebaseStore.updateMatch(match.id, {
          adminDecision: 'approved',
          adminNote: note || '',
          verificationStatus: VERIFICATION_STATUSES.PASSED,
          finderHandoverStatus: 'Handover Approved by Admin'
        });
        if (lost) await this.advanceReportStage(lost, 'Ready for Collection', 'Administrator', note || 'Claim approved. Ready for collection at Lost & Found Desk.');
        if (found) await this.advanceReportStage(found, 'Ready for Collection', 'Administrator', note || 'Owner verified. Please coordinate handover at Lost & Found Desk.');

        if (match.claimantId) {
          await this.pushNotification({
            userId: match.claimantId,
            title: 'Claim Approved — Ready for Collection!',
            message: `Admin approved your claim for ${match.itemSummary} (${match.id}). ${note || 'Collect at Campus Lost & Found Desk with your ID.'}`,
            reportId: lost ? lost.id : found?.id,
            matchId: match.id
          });
        }
        if (found) {
          await this.pushNotification({
            userId: found.userId,
            title: 'Handover Approved by Administrator',
            message: `Owner verified for found item ${found.id} (${found.itemName}). ${note || 'Please hand over at the Campus Lost & Found Desk.'}`,
            reportId: found.id,
            matchId: match.id
          });
        }
        await FirebaseStore.logAgent('Notification & Recovery Agent', 'Collection Ready', `Admin ${adminUser.name} approved ${match.id}. Notified claimant and finder.`);
      } else if (decision === 'rejected') {
        await FirebaseStore.updateMatch(match.id, {
          adminDecision: 'rejected',
          adminNote: note || '',
          verificationStatus: VERIFICATION_STATUSES.FAILED
        });
        if (lost) await this.advanceReportStage(lost, 'Searching for Matches', 'Administrator', note || 'Claim rejected; searching continues.');
        if (found) await this.advanceReportStage(found, 'Searching for Matches', 'Administrator', note || 'Claim rejected; awaiting rightful owner.');
        if (match.claimantId) {
          await this.pushNotification({
            userId: match.claimantId,
            title: 'Claim Not Approved',
            message: `Administrator rejected claim ${match.id}. Reason: ${note || 'Verification did not satisfy ownership requirements.'}`,
            reportId: lost ? lost.id : found?.id,
            matchId: match.id
          });
        }
        await FirebaseStore.logAgent('Notification & Recovery Agent', 'Claim Rejected', `Admin ${adminUser.name} rejected ${match.id}.`);
      } else if (decision === 'info_requested') {
        await FirebaseStore.updateMatch(match.id, {
          adminDecision: 'info_requested',
          adminNote: note || ''
        });
        if (lost) await this.advanceReportStage(lost, 'Ownership Verification Pending', 'Administrator', note || 'Administrator requested additional details.');
        if (match.claimantId) {
          await this.pushNotification({
            userId: match.claimantId,
            title: 'Additional Information Requested',
            message: `Admin requested more details for ${match.id}: ${note || 'Please update your verification response.'}`,
            reportId: lost ? lost.id : found?.id,
            matchId: match.id
          });
        }
        await FirebaseStore.logAgent('Notification & Recovery Agent', 'Additional Info Requested', `Admin ${adminUser.name} requested info for ${match.id}.`);
      } else if (decision === 'returned') {
        await FirebaseStore.updateMatch(match.id, {
          adminDecision: 'approved',
          adminNote: note || '',
          finderHandoverStatus: 'Handover Completed'
        });
        if (lost) await this.advanceReportStage(lost, 'Successfully Returned', 'Administrator', note || 'Item returned to verified owner.');
        if (found) await this.advanceReportStage(found, 'Successfully Returned', 'Administrator', note || 'Item handover completed.');
        if (match.claimantId) {
          await this.pushNotification({
            userId: match.claimantId,
            title: 'Item Successfully Recovered',
            message: `Recovery completed for ${match.itemSummary} (${match.id}). Thank you for using FindIt AI!`,
            reportId: lost ? lost.id : found?.id,
            matchId: match.id
          });
        }
        if (found) {
          await this.pushNotification({
            userId: found.userId,
            title: 'Handover Completed — Thank You!',
            message: `Found item ${found.id} (${found.itemName}) has been successfully returned to its verified owner.`,
            reportId: found.id,
            matchId: match.id
          });
        }
        await FirebaseStore.logAgent('Notification & Recovery Agent', 'Recovery Completed', `Match ${match.id} marked Successfully Returned by ${adminUser.name}.`);
      }
    }
  };

  // ==================== Firebase Store (Auth + Cloud Firestore) ====================
  const FirebaseStore = {
    state: {
      currentUser: null,
      reports: [],
      privateReportsById: {},
      matches: [],
      verificationsById: {},
      notifications: [],
      agentLogs: [],
      users: []
    },

    unsubs: {
      public: [],
      user: []
    },

    fb() {
      return global.FindItFirebase;
    },

    getCurrentUser() {
      return this.state.currentUser;
    },

    clearListeners(group) {
      this.unsubs[group].forEach((fn) => {
        try { fn(); } catch (_e) {}
      });
      this.unsubs[group] = [];
    },

    startPublicListeners(onUpdate, onError) {
      const { db, firestoreApi } = this.fb();
      const { collection, onSnapshot } = firestoreApi;
      this.clearListeners('public');

      const u1 = onSnapshot(
        collection(db, 'publicReports'),
        (snap) => {
          this.state.reports = snap.docs
            .map((d) => ({ id: d.id, ...d.data() }))
            .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
          onUpdate();
        },
        (err) => onError(err, 'publicReports')
      );

      const u2 = onSnapshot(
        collection(db, 'matches'),
        (snap) => {
          this.state.matches = snap.docs
            .map((d) => ({ id: d.id, ...d.data() }))
            .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
          onUpdate();
        },
        (err) => onError(err, 'matches')
      );

      this.unsubs.public.push(u1, u2);
    },

    startUserListeners(user, onUpdate, onError) {
      const { db, firestoreApi } = this.fb();
      const { collection, query, where, onSnapshot } = firestoreApi;
      this.clearListeners('user');

      this.state.privateReportsById = {};
      this.state.verificationsById = {};
      this.state.notifications = [];
      this.state.agentLogs = [];
      this.state.users = [];

      if (!user) {
        onUpdate();
        return;
      }

      const isAdmin = user.role === 'admin';

      // Private reports: Admin reads all; owners read only their own
      const privQuery = isAdmin
        ? collection(db, 'privateReports')
        : query(collection(db, 'privateReports'), where('userId', '==', user.uid));
      this.unsubs.user.push(
        onSnapshot(
          privQuery,
          (snap) => {
            const map = {};
            snap.docs.forEach((d) => { map[d.id] = d.data(); });
            this.state.privateReportsById = map;
            onUpdate();
          },
          (err) => onError(err, 'privateReports')
        )
      );

      // Verifications: Admin reads all; Students read only their own; Finders never read verifications
      if (isAdmin || user.role === 'student') {
        const verQuery = isAdmin
          ? collection(db, 'verifications')
          : query(collection(db, 'verifications'), where('claimantId', '==', user.uid));
        this.unsubs.user.push(
          onSnapshot(
            verQuery,
            (snap) => {
              const map = {};
              snap.docs.forEach((d) => { map[d.id] = d.data(); });
              this.state.verificationsById = map;
              onUpdate();
            },
            (err) => onError(err, 'verifications')
          )
        );
      }

      // Personal notifications
      let personalNotifs = [];
      let adminRoleNotifs = [];
      const mergeNotifs = () => {
        const byId = new Map();
        [...personalNotifs, ...adminRoleNotifs].forEach((n) => byId.set(n.id, n));
        this.state.notifications = [...byId.values()].sort((a, b) =>
          String(b.createdAt || '').localeCompare(String(a.createdAt || ''))
        );
        onUpdate();
      };

      this.unsubs.user.push(
        onSnapshot(
          query(collection(db, 'notifications'), where('userId', '==', user.uid)),
          (snap) => {
            personalNotifs = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
            mergeNotifs();
          },
          (err) => onError(err, 'notifications')
        )
      );

      if (isAdmin) {
        this.unsubs.user.push(
          onSnapshot(
            query(collection(db, 'notifications'), where('recipientRole', '==', 'admin')),
            (snap) => {
              adminRoleNotifs = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
              mergeNotifs();
            },
            (err) => onError(err, 'adminNotifications')
          )
        );

        this.unsubs.user.push(
          onSnapshot(
            collection(db, 'agentLogs'),
            (snap) => {
              this.state.agentLogs = snap.docs
                .map((d) => ({ id: d.id, ...d.data() }))
                .sort((a, b) => String(b.at || '').localeCompare(String(a.at || '')));
              onUpdate();
            },
            (err) => onError(err, 'agentLogs')
          )
        );

        this.unsubs.user.push(
          onSnapshot(
            collection(db, 'users'),
            (snap) => {
              this.state.users = snap.docs.map((d) => ({ uid: d.id, ...d.data() }));
              onUpdate();
            },
            (err) => onError(err, 'users')
          )
        );
      }
    },

    async registerUser({ name, email, password, role }) {
      const { auth, db, authApi, firestoreApi } = this.fb();
      const cred = await authApi.createUserWithEmailAndPassword(auth, email, password);
      await authApi.updateProfile(cred.user, { displayName: name });
      const profile = {
        uid: cred.user.uid,
        name,
        email,
        role: role === 'finder' ? 'finder' : 'student',
        createdAt: new Date().toISOString()
      };
      await firestoreApi.setDoc(firestoreApi.doc(db, 'users', cred.user.uid), profile);
      return profile;
    },

    async loginUser({ email, password }) {
      const { auth, authApi } = this.fb();
      return authApi.signInWithEmailAndPassword(auth, email, password);
    },

    async logoutUser() {
      const { auth, authApi } = this.fb();
      return authApi.signOut(auth);
    },

    async ensureUserProfile(fbUser) {
      const { db, firestoreApi } = this.fb();
      const ref = firestoreApi.doc(db, 'users', fbUser.uid);
      const snap = await firestoreApi.getDoc(ref);
      if (snap.exists()) {
        return { uid: fbUser.uid, ...snap.data() };
      }
      const profile = {
        uid: fbUser.uid,
        name: fbUser.displayName || (fbUser.email ? fbUser.email.split('@')[0] : 'User'),
        email: fbUser.email || '',
        role: 'student',
        createdAt: new Date().toISOString()
      };
      await firestoreApi.setDoc(ref, profile);
      return profile;
    },

    async saveReport(publicDoc, privateDoc) {
      const { db, firestoreApi } = this.fb();
      const batch = firestoreApi.writeBatch(db);
      batch.set(firestoreApi.doc(db, 'publicReports', publicDoc.id), publicDoc);
      batch.set(firestoreApi.doc(db, 'privateReports', publicDoc.id), privateDoc);
      await batch.commit();
    },

    async updatePublicReport(reportId, updates) {
      const { db, firestoreApi } = this.fb();
      await firestoreApi.updateDoc(firestoreApi.doc(db, 'publicReports', reportId), updates);
    },

    async saveMatch(matchObj) {
      const { db, firestoreApi } = this.fb();
      await firestoreApi.setDoc(firestoreApi.doc(db, 'matches', matchObj.id), matchObj);
    },

    async updateMatch(matchId, updates) {
      const { db, firestoreApi } = this.fb();
      await firestoreApi.updateDoc(firestoreApi.doc(db, 'matches', matchId), updates);
    },

    async saveVerification(verificationDoc) {
      const { db, firestoreApi } = this.fb();
      await firestoreApi.setDoc(firestoreApi.doc(db, 'verifications', verificationDoc.matchId), verificationDoc);
    },

    async saveNotification(notifObj) {
      const { db, firestoreApi } = this.fb();
      await firestoreApi.setDoc(firestoreApi.doc(db, 'notifications', notifObj.id), notifObj);
    },

    async markNotificationRead(notifId) {
      const { db, firestoreApi } = this.fb();
      await firestoreApi.updateDoc(firestoreApi.doc(db, 'notifications', notifId), { read: true });
    },

    async markAllNotificationsRead(notifications) {
      const { db, firestoreApi } = this.fb();
      const unread = notifications.filter((n) => !n.read);
      if (!unread.length) return;
      const batch = firestoreApi.writeBatch(db);
      unread.forEach((n) => {
        batch.update(firestoreApi.doc(db, 'notifications', n.id), { read: true });
      });
      await batch.commit();
    },

    async logAgent(agent, action, detail) {
      const { db, firestoreApi } = this.fb();
      const id = generateUniqueId('LOG');
      const actorUid = this.state.currentUser?.uid || '';
      try {
        await firestoreApi.setDoc(firestoreApi.doc(db, 'agentLogs', id), {
          id,
          at: new Date().toISOString(),
          agent,
          action,
          detail,
          actorUid
        });
      } catch (_err) {
        // Non-blocking if guest or rules restrict logging
      }
    },

    async seedSampleReportsToFirestore(adminUser) {
      const { db, firestoreApi } = this.fb();
      const batch = firestoreApi.writeBatch(db);

      const samplePublic = [
        {
          id: 'SAMPLE-L1',
          type: 'lost',
          userId: adminUser.uid,
          userName: 'Sample Student',
          itemName: 'Insulated Water Bottle',
          category: 'Water Bottles',
          colour: 'Blue',
          brand: 'Milton',
          date: '2026-12-10',
          time: '09:30',
          location: 'Central Library',
          description: '750ml matte blue stainless steel water bottle with flip cap.',
          photoDataUrl: '',
          stage: 'Potential Match Found',
          withdrawn: false,
          isDemo: true,
          createdAt: '2026-12-10T09:45:00.000Z',
          history: [
            { at: '2026-12-10T09:45:00.000Z', stage: 'Report Submitted', actor: 'Sample Seed', note: 'Sample lost report added to Firestore.' },
            { at: '2026-12-10T10:15:00.000Z', stage: 'Potential Match Found', actor: 'Matching Agent', note: 'Matched with SAMPLE-F1.' }
          ]
        },
        {
          id: 'SAMPLE-L2',
          type: 'lost',
          userId: adminUser.uid,
          userName: 'Sample Student',
          itemName: 'Spiral Notebook',
          category: 'Books and Notebooks',
          colour: 'Black',
          brand: 'Classmate',
          date: '2026-12-09',
          time: '14:15',
          location: 'Classroom B-204',
          description: 'Black cover A4 spiral notebook used for Computer Networks notes.',
          photoDataUrl: '',
          stage: 'Searching for Matches',
          withdrawn: false,
          isDemo: true,
          createdAt: '2026-12-09T15:00:00.000Z',
          history: [{ at: '2026-12-09T15:00:00.000Z', stage: 'Report Submitted', actor: 'Sample Seed', note: 'Sample lost report added.' }]
        },
        {
          id: 'SAMPLE-L3',
          type: 'lost',
          userId: adminUser.uid,
          userName: 'Sample Student',
          itemName: 'Wireless Earphones',
          category: 'Mobile Accessories',
          colour: 'Black',
          brand: 'boAt',
          date: '2026-12-09',
          time: '12:40',
          location: 'College Cafeteria',
          description: 'Black wireless earbuds inside compact charging case.',
          photoDataUrl: '',
          stage: 'Potential Match Found',
          withdrawn: false,
          isDemo: true,
          createdAt: '2026-12-09T13:10:00.000Z',
          history: [{ at: '2026-12-09T13:10:00.000Z', stage: 'Potential Match Found', actor: 'Matching Agent', note: 'Matched with SAMPLE-F3.' }]
        },
        {
          id: 'SAMPLE-L4',
          type: 'lost',
          userId: adminUser.uid,
          userName: 'Sample Student',
          itemName: 'Student Backpack',
          category: 'Bags',
          colour: 'Navy Blue',
          brand: 'Skybags',
          date: '2026-12-08',
          time: '17:00',
          location: 'Near Auditorium',
          description: 'Medium navy backpack with two zippered compartments and side mesh pocket.',
          photoDataUrl: '',
          stage: 'Searching for Matches',
          withdrawn: false,
          isDemo: true,
          createdAt: '2026-12-08T17:30:00.000Z',
          history: [{ at: '2026-12-08T17:30:00.000Z', stage: 'Searching for Matches', actor: 'Matching Agent', note: 'No match found yet.' }]
        },
        {
          id: 'SAMPLE-F1',
          type: 'found',
          userId: adminUser.uid,
          userName: 'Sample Finder',
          itemName: 'Blue Water Bottle',
          category: 'Water Bottles',
          colour: 'Blue',
          brand: 'Milton',
          date: '2026-12-10',
          time: '10:05',
          location: 'Near Central Library',
          description: 'Blue metal water bottle left near the library reading bench.',
          photoDataUrl: '',
          stage: 'Potential Match Found',
          finderHandoverNote: 'Handed to Library Security Desk.',
          withdrawn: false,
          isDemo: true,
          createdAt: '2026-12-10T10:15:00.000Z',
          history: [{ at: '2026-12-10T10:15:00.000Z', stage: 'Potential Match Found', actor: 'Matching Agent', note: 'Matched with SAMPLE-L1.' }]
        },
        {
          id: 'SAMPLE-F2',
          type: 'found',
          userId: adminUser.uid,
          userName: 'Sample Finder',
          itemName: 'Black Notebook',
          category: 'Books and Notebooks',
          colour: 'Black',
          brand: '',
          date: '2026-12-09',
          time: '16:00',
          location: 'Classroom B-204',
          description: 'Black spiral notebook found under the second row desk.',
          photoDataUrl: '',
          stage: 'Searching for Matches',
          finderHandoverNote: 'Kept at Block B Reception.',
          withdrawn: false,
          isDemo: true,
          createdAt: '2026-12-09T16:10:00.000Z',
          history: [{ at: '2026-12-09T16:10:00.000Z', stage: 'Report Submitted', actor: 'Sample Seed', note: 'Sample found report added.' }]
        },
        {
          id: 'SAMPLE-F3',
          type: 'found',
          userId: adminUser.uid,
          userName: 'Sample Finder',
          itemName: 'Earphones Case',
          category: 'Mobile Accessories',
          colour: 'Black',
          brand: 'boAt',
          date: '2026-12-09',
          time: '13:20',
          location: 'Near Cafeteria Counter',
          description: 'Black wireless earphones found near the cafeteria seating area.',
          photoDataUrl: '',
          stage: 'Potential Match Found',
          finderHandoverNote: '',
          withdrawn: false,
          isDemo: true,
          createdAt: '2026-12-09T13:30:00.000Z',
          history: [{ at: '2026-12-09T13:30:00.000Z', stage: 'Potential Match Found', actor: 'Matching Agent', note: 'Matched with SAMPLE-L3.' }]
        }
      ];

      const privateClues = {
        'SAMPLE-L1': 'Small rocket sticker on the bottom and minor dent near the neck.',
        'SAMPLE-L2': 'Blue sticky tab on page 12 and hand-drawn flowchart on inside back cover.',
        'SAMPLE-L3': 'Tiny silver scratch on lid hinge and silicone ear tip replaced on left bud.',
        'SAMPLE-L4': 'Yellow astronomy club enamel pin on front pocket zipper.'
      };

      samplePublic.forEach((docData) => {
        batch.set(firestoreApi.doc(db, 'publicReports', docData.id), docData);
        batch.set(firestoreApi.doc(db, 'privateReports', docData.id), {
          reportId: docData.id,
          userId: adminUser.uid,
          identifyingInfo: privateClues[docData.id] || '',
          contactMethod: 'In-App Notification & Campus Desk Pickup',
          createdAt: docData.createdAt
        });
      });

      const m1 = MatchingAgent.buildMatchObject(samplePublic[0], samplePublic[4], 'SAMPLE-M1', {
        verificationStatus: VERIFICATION_STATUSES.PENDING,
        questions: VerificationAgent.generateQuestions(samplePublic[0]),
        isDemo: true
      });
      const m2 = MatchingAgent.buildMatchObject(samplePublic[1], samplePublic[5], 'SAMPLE-M2', {
        verificationStatus: VERIFICATION_STATUSES.PENDING,
        questions: VerificationAgent.generateQuestions(samplePublic[1]),
        isDemo: true
      });
      const m3 = MatchingAgent.buildMatchObject(samplePublic[2], samplePublic[6], 'SAMPLE-M3', {
        verificationStatus: VERIFICATION_STATUSES.NOT_STARTED,
        questions: VerificationAgent.generateQuestions(samplePublic[2]),
        isDemo: true
      });
      [m1, m2, m3].forEach((m) => batch.set(firestoreApi.doc(db, 'matches', m.id), m));

      await batch.commit();
      await this.logAgent('Notification & Recovery Agent', 'Sample Reports Seeded', 'Administrator seeded 7 sample reports and 3 sample matches to Cloud Firestore.');
    }
  };

  // ==================== Application Controller & UI ====================
  const AppUI = {
    currentView: 'home',
    searchTab: 'all',
    myTab: 'reports',
    adminTab: 'claims',
    lostPhotoDataUrl: '',
    foundPhotoDataUrl: '',
    firebaseInitialized: false,

    init() {
      this.populateCategorySelects();
      this.setDefaultDates();
      this.bindEvents();
      this.initFirebaseConnection();
    },

    initFirebaseConnection() {
      const start = () => {
        if (this.firebaseInitialized) return;
        const fb = global.FindItFirebase;
        if (!fb) return;
        this.firebaseInitialized = true;

        const badge = document.getElementById('storageModeBadge');
        if (badge) badge.textContent = `Firebase Connected • ${fb.projectId}`;

        const onFirestoreError = (err, colName) => {
          if (err?.code === 'permission-denied') {
            this.setBannerWarning(`Firestore permission denied on "${colName}". Deploy firestore.rules or check Firestore rules in Firebase Console.`);
          } else {
            this.setBannerWarning(`Firestore sync issue (${colName}): ${err?.message || 'Check connection'}`);
          }
        };

        FirebaseStore.startPublicListeners(() => this.renderAll(), onFirestoreError);

        fb.authApi.onAuthStateChanged(fb.auth, async (fbUser) => {
          try {
            if (fbUser) {
              const profile = await FirebaseStore.ensureUserProfile(fbUser);
              FirebaseStore.state.currentUser = profile;
              FirebaseStore.startUserListeners(profile, () => this.renderAll(), onFirestoreError);
            } else {
              FirebaseStore.state.currentUser = null;
              FirebaseStore.startUserListeners(null, () => this.renderAll(), onFirestoreError);
            }
          } catch (err) {
            this.toast(`Profile load error: ${err?.message || err}`, 'error');
          }
          this.renderAll();
        });
      };

      if (global.FindItFirebase) {
        start();
      } else {
        global.addEventListener('findit-firebase-ready', start, { once: true });
        if (global.location?.protocol === 'file:') {
          this.setBannerWarning('Opened via file:// — Firebase ES modules require an HTTP server (run "npx serve ." in project folder).');
        }
      }
    },

    setBannerWarning(msg) {
      const badge = document.getElementById('storageModeBadge');
      const note = document.getElementById('modeNote');
      if (badge) {
        badge.textContent = 'Firebase Setup Attention Needed';
        badge.className = 'badge badge-demo';
      }
      if (note) note.textContent = msg;
    },

    populateCategorySelects() {
      const selects = ['searchCategory', 'lostCategory', 'foundCategory', 'adminFilterCategory'];
      selects.forEach((id) => {
        const el = document.getElementById(id);
        if (!el) return;
        const firstOpt = el.querySelector('option');
        el.innerHTML = '';
        if (firstOpt && firstOpt.value === '') {
          el.appendChild(firstOpt);
        } else {
          const placeholder = document.createElement('option');
          placeholder.value = '';
          placeholder.textContent = 'Select a category';
          el.appendChild(placeholder);
        }
        CATEGORIES.forEach((cat) => {
          const opt = document.createElement('option');
          opt.value = cat;
          opt.textContent = cat;
          el.appendChild(opt);
        });
      });
    },

    setDefaultDates() {
      const today = new Date().toISOString().slice(0, 10);
      const lostDate = document.getElementById('lostDate');
      const foundDate = document.getElementById('foundDate');
      if (lostDate && !lostDate.value) lostDate.value = today;
      if (foundDate && !foundDate.value) foundDate.value = today;
    },

    bindEvents() {
      document.querySelectorAll('[data-view]').forEach((btn) => {
        btn.addEventListener('click', () => {
          this.navigate(btn.dataset.view);
          document.getElementById('mainNav')?.classList.remove('open');
          document.getElementById('navToggle')?.setAttribute('aria-expanded', 'false');
        });
      });

      document.querySelectorAll('[data-view-jump]').forEach((btn) => {
        btn.addEventListener('click', () => this.navigate(btn.dataset.viewJump));
      });

      document.querySelector('.brand')?.addEventListener('click', (e) => {
        e.preventDefault();
        this.navigate('home');
      });

      const navToggle = document.getElementById('navToggle');
      navToggle?.addEventListener('click', () => {
        const nav = document.getElementById('mainNav');
        const open = nav.classList.toggle('open');
        navToggle.setAttribute('aria-expanded', String(open));
      });

      document.getElementById('openLoginBtn')?.addEventListener('click', () => this.openAuthModal('login'));
      document.getElementById('openRegisterBtn')?.addEventListener('click', () => this.openAuthModal('register'));
      document.getElementById('lostPromptLoginBtn')?.addEventListener('click', () => this.openAuthModal('login'));
      document.getElementById('lostPromptRegisterBtn')?.addEventListener('click', () => this.openAuthModal('register'));
      document.getElementById('foundPromptLoginBtn')?.addEventListener('click', () => this.openAuthModal('login'));
      document.getElementById('foundPromptRegisterBtn')?.addEventListener('click', () => this.openAuthModal('register'));
      document.getElementById('myReportsLoginBtn')?.addEventListener('click', () => this.openAuthModal('login'));
      document.getElementById('logoutBtn')?.addEventListener('click', () => this.logout());

      document.getElementById('notificationBellBtn')?.addEventListener('click', () => this.navigate('notifications'));
      document.getElementById('markAllNotifsReadBtn')?.addEventListener('click', () => this.markAllNotificationsRead());

      document.getElementById('openArchitectureInfoBtn')?.addEventListener('click', () => this.openArchitectureModal());
      document.getElementById('footerInfoBtn')?.addEventListener('click', () => this.openArchitectureModal());

      document.getElementById('adminSeedSamplesBtn')?.addEventListener('click', async () => {
        const user = FirebaseStore.getCurrentUser();
        if (!user || user.role !== 'admin') return;
        try {
          await FirebaseStore.seedSampleReportsToFirestore(user);
          this.toast('Sample demonstration reports seeded to Cloud Firestore.', 'success');
        } catch (err) {
          this.toast(`Failed to seed sample reports: ${err?.message || err}`, 'error');
        }
      });

      this.bindImageUpload('lostPhoto', 'lostPhotoPreview', 'lostPhotoPreviewImg', 'lostPhotoClearBtn', 'lostNoPhotoCheck', (url) => {
        this.lostPhotoDataUrl = url;
      });
      this.bindImageUpload('foundPhoto', 'foundPhotoPreview', 'foundPhotoPreviewImg', 'foundPhotoClearBtn', 'foundNoPhotoCheck', (url) => {
        this.foundPhotoDataUrl = url;
      });

      document.getElementById('reportLostForm')?.addEventListener('submit', (e) => {
        e.preventDefault();
        this.handleLostSubmit();
      });
      document.getElementById('resetLostFormBtn')?.addEventListener('click', () => {
        this.lostPhotoDataUrl = '';
        document.getElementById('lostPhotoPreview')?.classList.add('hidden');
        this.clearFormErrors('reportLostForm');
      });

      document.getElementById('reportFoundForm')?.addEventListener('submit', (e) => {
        e.preventDefault();
        this.handleFoundSubmit();
      });
      document.getElementById('resetFoundFormBtn')?.addEventListener('click', () => {
        this.foundPhotoDataUrl = '';
        document.getElementById('foundPhotoPreview')?.classList.add('hidden');
        this.clearFormErrors('reportFoundForm');
      });

      document.querySelectorAll('[data-search-tab]').forEach((btn) => {
        btn.addEventListener('click', () => {
          this.searchTab = btn.dataset.searchTab;
          document.querySelectorAll('[data-search-tab]').forEach((b) => b.classList.toggle('active', b === btn));
          this.renderSearch();
        });
      });
      ['searchKeyword', 'searchCategory', 'searchLocation', 'searchDate', 'searchScope'].forEach((id) => {
        document.getElementById(id)?.addEventListener('input', () => this.renderSearch());
        document.getElementById(id)?.addEventListener('change', () => this.renderSearch());
      });
      document.getElementById('clearSearchFiltersBtn')?.addEventListener('click', () => {
        document.getElementById('searchFilterForm')?.reset();
        this.searchTab = 'all';
        document.querySelectorAll('[data-search-tab]').forEach((b) => b.classList.toggle('active', b.dataset.searchTab === 'all'));
        this.renderSearch();
      });

      document.querySelectorAll('[data-my-tab]').forEach((btn) => {
        btn.addEventListener('click', () => {
          this.myTab = btn.dataset.myTab;
          document.querySelectorAll('[data-my-tab]').forEach((b) => b.classList.toggle('active', b === btn));
          this.renderMyReports();
        });
      });

      document.querySelectorAll('[data-admin-tab]').forEach((btn) => {
        btn.addEventListener('click', () => {
          this.adminTab = btn.dataset.adminTab;
          document.querySelectorAll('[data-admin-tab]').forEach((b) => b.classList.toggle('active', b === btn));
          this.renderAdmin();
        });
      });
      ['adminFilterSearch', 'adminFilterType', 'adminFilterCategory', 'adminFilterLocation', 'adminFilterDate'].forEach((id) => {
        document.getElementById(id)?.addEventListener('input', () => this.renderAdmin());
        document.getElementById(id)?.addEventListener('change', () => this.renderAdmin());
      });

      document.getElementById('modalCloseBtn')?.addEventListener('click', () => this.closeModal());
      document.getElementById('modalBackdrop')?.addEventListener('click', (e) => {
        if (e.target.id === 'modalBackdrop') this.closeModal();
      });
      document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') this.closeModal();
      });
    },

    bindImageUpload(inputId, previewBoxId, imgId, clearBtnId, noPhotoCheckId, setter) {
      const input = document.getElementById(inputId);
      const previewBox = document.getElementById(previewBoxId);
      const img = document.getElementById(imgId);
      const clearBtn = document.getElementById(clearBtnId);
      const noPhotoCheck = document.getElementById(noPhotoCheckId);

      input?.addEventListener('change', () => {
        const file = input.files?.[0];
        if (!file) return;
        if (!file.type.startsWith('image/')) {
          this.toast('Please select a valid image file (PNG, JPG, WebP, GIF).', 'error');
          input.value = '';
          return;
        }
        if (file.size > 5 * 1024 * 1024) {
          this.toast('Image must be under 5 MB.', 'error');
          input.value = '';
          return;
        }
        const reader = new FileReader();
        reader.onload = () => {
          const tempImg = new Image();
          tempImg.onload = () => {
            const maxDim = 520;
            const scale = Math.min(1, maxDim / Math.max(tempImg.width, tempImg.height));
            const canvas = document.createElement('canvas');
            canvas.width = Math.round(tempImg.width * scale);
            canvas.height = Math.round(tempImg.height * scale);
            const ctx = canvas.getContext('2d');
            ctx.drawImage(tempImg, 0, 0, canvas.width, canvas.height);
            const dataUrl = canvas.toDataURL('image/jpeg', 0.72);
            if (dataUrl.length > 450000) {
              this.toast('Compressed image is still too large for Firestore document storage. Try a smaller photo.', 'error');
              input.value = '';
              return;
            }
            setter(dataUrl);
            img.src = dataUrl;
            previewBox.classList.remove('hidden');
            if (noPhotoCheck) noPhotoCheck.checked = false;
          };
          tempImg.src = reader.result;
        };
        reader.readAsDataURL(file);
      });

      clearBtn?.addEventListener('click', () => {
        input.value = '';
        setter('');
        previewBox.classList.add('hidden');
      });

      noPhotoCheck?.addEventListener('change', () => {
        if (noPhotoCheck.checked) {
          input.value = '';
          setter('');
          previewBox.classList.add('hidden');
        }
      });
    },

    navigate(viewName) {
      this.currentView = viewName;
      document.querySelectorAll('.view').forEach((v) => v.classList.toggle('active', v.id === `view-${viewName}`));
      document.querySelectorAll('.nav-link').forEach((l) => l.classList.toggle('active', l.dataset.view === viewName));
      this.renderAll();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    },

    // ==================== Firebase Auth ====================
    async logout() {
      try {
        await FirebaseStore.logoutUser();
        if (this.currentView === 'admin') this.navigate('home');
        this.toast('Signed out.', 'info');
      } catch (err) {
        this.toast(friendlyAuthError(err), 'error');
      }
    },

    openAuthModal(mode) {
      const isRegister = mode === 'register';
      const title = isRegister ? 'Create FindIt AI Account' : 'Login to FindIt AI';
      const html = `
        <div class="alert alert-info">
          <strong>Firebase Email/Password Authentication:</strong> Accounts are authenticated via Firebase Auth and stored in Cloud Firestore. Admin privileges are assigned in Firestore (<code>users/{uid}.role = "admin"</code>).
        </div>
        <form id="authModalForm" class="form-card" novalidate>
          ${isRegister ? `
            <div class="form-group">
              <label for="authName">Full Name <span class="req">*</span></label>
              <input type="text" id="authName" required placeholder="e.g. Riya Patel" />
            </div>
            <div class="form-group">
              <label for="authRole">Account Role <span class="req">*</span></label>
              <select id="authRole" required>
                <option value="student">Student / General User</option>
                <option value="finder">Finder (Report &amp; Handover Found Items)</option>
              </select>
            </div>
          ` : ''}
          <div class="form-group">
            <label for="authEmail">Email Address <span class="req">*</span></label>
            <input type="email" id="authEmail" required placeholder="you@campus.edu" />
          </div>
          <div class="form-group">
            <label for="authPassword">Password <span class="req">*</span></label>
            <input type="password" id="authPassword" required placeholder="Minimum 6 characters" />
          </div>
          <span class="field-error" id="authModalError"></span>
          <div class="form-actions">
            <button type="submit" class="btn btn-accent" id="authSubmitBtn">${isRegister ? 'Create Account' : 'Login'}</button>
            <button type="button" class="btn btn-outline" id="switchAuthModeBtn">
              ${isRegister ? 'Already have an account? Login' : 'Need an account? Register'}
            </button>
          </div>
        </form>
      `;
      this.openModal(title, html);

      document.getElementById('switchAuthModeBtn')?.addEventListener('click', () => {
        this.openAuthModal(isRegister ? 'login' : 'register');
      });

      document.getElementById('authModalForm')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        if (!global.FindItFirebase) {
          document.getElementById('authModalError').textContent = 'Firebase SDK is not loaded (serve via HTTP/HTTPS, not file://).';
          return;
        }
        const email = document.getElementById('authEmail').value.trim();
        const password = document.getElementById('authPassword').value;
        const errEl = document.getElementById('authModalError');
        const submitBtn = document.getElementById('authSubmitBtn');
        errEl.textContent = '';

        if (!email || !email.includes('@')) {
          errEl.textContent = 'Please enter a valid email address.';
          return;
        }
        if (!password || password.length < 6) {
          errEl.textContent = 'Password must be at least 6 characters.';
          return;
        }

        submitBtn.disabled = true;
        try {
          if (isRegister) {
            const name = document.getElementById('authName').value.trim();
            const role = document.getElementById('authRole').value;
            if (!name) {
              errEl.textContent = 'Please enter your full name.';
              submitBtn.disabled = false;
              return;
            }
            const profile = await FirebaseStore.registerUser({ name, email, password, role });
            this.closeModal();
            this.toast(`Welcome, ${profile.name}! Account created in Firebase.`, 'success');
          } else {
            await FirebaseStore.loginUser({ email, password });
            this.closeModal();
            this.toast('Signed in with Firebase Authentication.', 'success');
          }
        } catch (err) {
          errEl.textContent = friendlyAuthError(err);
        } finally {
          submitBtn.disabled = false;
        }
      });
    },

    // ==================== Form Validation & Submission ====================
    clearFormErrors(formId) {
      document.querySelectorAll(`#${formId} .field-error`).forEach((el) => {
        el.textContent = '';
      });
    },

    setFieldError(id, msg) {
      const el = document.getElementById(id);
      if (el) el.textContent = msg;
    },

    async handleLostSubmit() {
      const user = FirebaseStore.getCurrentUser();
      if (!user) {
        this.toast('Please sign in first to submit a Lost Item report.', 'warning');
        this.openAuthModal('login');
        return;
      }

      this.clearFormErrors('reportLostForm');
      const itemName = document.getElementById('lostItemName').value.trim();
      const category = document.getElementById('lostCategory').value.trim();
      const colour = document.getElementById('lostColour').value.trim();
      const brand = document.getElementById('lostBrand').value.trim();
      const date = document.getElementById('lostDate').value.trim();
      const time = document.getElementById('lostTime').value.trim();
      const location = document.getElementById('lostLocation').value.trim();
      const description = document.getElementById('lostDescription').value.trim();
      const identifyingInfo = document.getElementById('lostIdentifyingInfo').value.trim();
      const contactMethod = document.getElementById('lostContactMethod').value.trim();
      const noPhoto = document.getElementById('lostNoPhotoCheck').checked;

      let valid = true;
      if (!itemName) { this.setFieldError('err-lostItemName', 'Item name is required.'); valid = false; }
      if (!category) { this.setFieldError('err-lostCategory', 'Please choose a category.'); valid = false; }
      if (!colour) { this.setFieldError('err-lostColour', 'Item colour is required.'); valid = false; }
      if (!date) { this.setFieldError('err-lostDate', 'Date lost is required.'); valid = false; }
      if (!time) { this.setFieldError('err-lostTime', 'Approximate time lost is required.'); valid = false; }
      if (!location) { this.setFieldError('err-lostLocation', 'Location is required.'); valid = false; }
      if (!description || description.length < 8) { this.setFieldError('err-lostDescription', 'Please enter at least 8 characters describing general features.'); valid = false; }
      if (containsSensitivePII(description)) {
        this.setFieldError('err-lostDescription', 'Please remove phone numbers, emails, or ID numbers from the public description.');
        valid = false;
      }
      if (!this.lostPhotoDataUrl && !noPhoto) {
        this.setFieldError('err-lostPhoto', 'Upload a photograph or check "I do not currently have a photograph".');
        valid = false;
      }
      if (!identifyingInfo || identifyingInfo.length < 6) {
        this.setFieldError('err-lostIdentifyingInfo', 'Provide private identifying details so ownership can be verified.');
        valid = false;
      }
      if (!contactMethod) { this.setFieldError('err-lostContactMethod', 'Select a preferred contact method.'); valid = false; }

      if (!valid) {
        this.toast('Please fix the highlighted validation errors.', 'error');
        return;
      }

      const submitBtn = document.getElementById('submitLostBtn');
      submitBtn.disabled = true;
      try {
        const id = generateUniqueId('LOST');
        const now = new Date().toISOString();
        const publicDoc = {
          id,
          type: 'lost',
          userId: user.uid,
          userName: user.name,
          itemName,
          category,
          colour,
          brand,
          date,
          time,
          location,
          description,
          photoDataUrl: this.lostPhotoDataUrl,
          stage: 'Searching for Matches',
          withdrawn: false,
          isDemo: false,
          createdAt: now,
          history: [
            { at: now, stage: 'Report Submitted', actor: user.name, note: 'Lost item report submitted.' },
            { at: now, stage: 'Searching for Matches', actor: 'Matching Agent', note: 'Comparing against found items.' }
          ]
        };
        const privateDoc = {
          reportId: id,
          userId: user.uid,
          identifyingInfo,
          contactMethod,
          createdAt: now
        };

        await FirebaseStore.saveReport(publicDoc, privateDoc);
        const matches = await MatchingAgent.runForReport(FirebaseStore.state, publicDoc);

        document.getElementById('reportLostForm').reset();
        this.lostPhotoDataUrl = '';
        document.getElementById('lostPhotoPreview')?.classList.add('hidden');
        this.setDefaultDates();

        this.openSubmissionModal(publicDoc, matches);
      } catch (err) {
        this.toast(`Could not save report to Firestore: ${err?.message || err}`, 'error');
      } finally {
        submitBtn.disabled = false;
      }
    },

    async handleFoundSubmit() {
      const user = FirebaseStore.getCurrentUser();
      if (!user) {
        this.toast('Please sign in first to submit a Found Item report.', 'warning');
        this.openAuthModal('login');
        return;
      }

      this.clearFormErrors('reportFoundForm');
      const itemName = document.getElementById('foundItemName').value.trim();
      const category = document.getElementById('foundCategory').value.trim();
      const colour = document.getElementById('foundColour').value.trim();
      const brand = document.getElementById('foundBrand').value.trim();
      const date = document.getElementById('foundDate').value.trim();
      const time = document.getElementById('foundTime').value.trim();
      const location = document.getElementById('foundLocation').value.trim();
      const description = document.getElementById('foundDescription').value.trim();
      const contactMethod = document.getElementById('foundContactMethod').value.trim();
      const noPhoto = document.getElementById('foundNoPhotoCheck').checked;
      const privacyAck = document.getElementById('foundPrivacyAck').checked;

      let valid = true;
      if (!itemName) { this.setFieldError('err-foundItemName', 'Item name/type is required.'); valid = false; }
      if (!category) { this.setFieldError('err-foundCategory', 'Please choose a category.'); valid = false; }
      if (!colour) { this.setFieldError('err-foundColour', 'Item colour is required.'); valid = false; }
      if (!date) { this.setFieldError('err-foundDate', 'Date found is required.'); valid = false; }
      if (!time) { this.setFieldError('err-foundTime', 'Approximate time found is required.'); valid = false; }
      if (!location) { this.setFieldError('err-foundLocation', 'Location where found is required.'); valid = false; }
      if (!description || description.length < 8) { this.setFieldError('err-foundDescription', 'Please enter a general description (min 8 chars).'); valid = false; }
      if (containsSensitivePII(description)) {
        this.setFieldError('err-foundDescription', 'Blocked: Do not publish phone numbers, email addresses, or ID card numbers.');
        valid = false;
      }
      if (!this.foundPhotoDataUrl && !noPhoto) {
        this.setFieldError('err-foundPhoto', 'Upload a photograph or check "Photo not available".');
        valid = false;
      }
      if (!contactMethod) { this.setFieldError('err-foundContactMethod', 'Select a preferred contact method.'); valid = false; }
      if (!privacyAck) { this.setFieldError('err-foundPrivacyAck', 'Please confirm the privacy rule above.'); valid = false; }

      if (!valid) {
        this.toast('Please fix the highlighted validation errors.', 'error');
        return;
      }

      const submitBtn = document.getElementById('submitFoundBtn');
      submitBtn.disabled = true;
      try {
        const id = generateUniqueId('FOUND');
        const now = new Date().toISOString();
        const publicDoc = {
          id,
          type: 'found',
          userId: user.uid,
          userName: user.name,
          itemName,
          category,
          colour,
          brand,
          date,
          time,
          location,
          description,
          photoDataUrl: this.foundPhotoDataUrl,
          stage: 'Searching for Matches',
          finderHandoverNote: '',
          withdrawn: false,
          isDemo: false,
          createdAt: now,
          history: [
            { at: now, stage: 'Report Submitted', actor: user.name, note: 'Found item report submitted.' },
            { at: now, stage: 'Searching for Matches', actor: 'Matching Agent', note: 'Checking existing lost reports.' }
          ]
        };
        const privateDoc = {
          reportId: id,
          userId: user.uid,
          identifyingInfo: '',
          contactMethod,
          createdAt: now
        };

        await FirebaseStore.saveReport(publicDoc, privateDoc);
        const matches = await MatchingAgent.runForReport(FirebaseStore.state, publicDoc);

        document.getElementById('reportFoundForm').reset();
        this.foundPhotoDataUrl = '';
        document.getElementById('foundPhotoPreview')?.classList.add('hidden');
        this.setDefaultDates();

        this.openSubmissionModal(publicDoc, matches);
      } catch (err) {
        this.toast(`Could not save report to Firestore: ${err?.message || err}`, 'error');
      } finally {
        submitBtn.disabled = false;
      }
    },

    openSubmissionModal(report, matches) {
      const matchSummary = matches.length
        ? `<div class="alert alert-success"><strong>Matching Agent found ${matches.length} potential match(es)!</strong> View details in <em>My Reports</em> to start ownership verification.</div>`
        : `<div class="alert alert-info"><strong>Matching Agent scanned active reports:</strong> No match crossed the 55% threshold yet. You will receive an in-app notification if a matching report arrives.</div>`;

      this.openModal('Report Saved to Cloud Firestore', `
        <p>Your ${escapeHtml(report.type)} item report has been saved with unique Report ID:</p>
        <p><span class="badge badge-navy" style="font-size:1rem;padding:0.35rem 0.85rem;">${escapeHtml(report.id)}</span></p>
        ${matchSummary}
        ${this.renderTrackerHtml(report.stage)}
        <div class="btn-row">
          <button type="button" class="btn btn-accent" id="goToMyReportsAfterSubmit">Go to My Reports</button>
          <button type="button" class="btn btn-outline" id="closeSubmitModalBtn">Stay Here</button>
        </div>
      `);

      document.getElementById('goToMyReportsAfterSubmit')?.addEventListener('click', () => {
        this.closeModal();
        this.navigate('my-reports');
      });
      document.getElementById('closeSubmitModalBtn')?.addEventListener('click', () => this.closeModal());
    },

    // ==================== Rendering ====================
    renderAll() {
      this.renderAuthHeader();
      this.renderHome();
      if (this.currentView === 'search') this.renderSearch();
      if (this.currentView === 'report-lost' || this.currentView === 'report-found') this.renderFormAuthNotices();
      if (this.currentView === 'my-reports') this.renderMyReports();
      if (this.currentView === 'notifications') this.renderNotifications();
      if (this.currentView === 'admin') this.renderAdmin();
    },

    renderAuthHeader() {
      const user = FirebaseStore.getCurrentUser();
      const guestControls = document.getElementById('authGuestControls');
      const userControls = document.getElementById('authUserControls');
      const navAdmin = document.getElementById('navAdmin');

      if (user) {
        guestControls.classList.add('hidden');
        userControls.classList.remove('hidden');
        document.getElementById('currentUserName').textContent = user.name;
        document.getElementById('currentUserRoleBadge').textContent = user.role;
        navAdmin.classList.toggle('hidden', user.role !== 'admin');
      } else {
        guestControls.classList.remove('hidden');
        userControls.classList.add('hidden');
        navAdmin.classList.add('hidden');
      }

      const unread = user
        ? FirebaseStore.state.notifications.filter((n) => !n.read).length
        : 0;
      const badge = document.getElementById('notifUnreadCount');
      badge.textContent = String(unread);
      badge.classList.toggle('hidden', unread === 0);
    },

    renderFormAuthNotices() {
      const user = FirebaseStore.getCurrentUser();
      document.getElementById('lostAuthNotice')?.classList.toggle('hidden', Boolean(user));
      document.getElementById('foundAuthNotice')?.classList.toggle('hidden', Boolean(user));
    },

    renderHome() {
      const reports = FirebaseStore.state.reports.filter((r) => !r.withdrawn);
      const lostCount = reports.filter((r) => r.type === 'lost').length;
      const foundCount = reports.filter((r) => r.type === 'found').length;
      const matchCount = FirebaseStore.state.matches.filter((m) => m.adminDecision !== 'rejected').length;
      const recoveredCount = reports.filter((r) => r.stage === 'Successfully Returned').length;

      document.getElementById('statTotalLost').textContent = String(lostCount);
      document.getElementById('statTotalFound').textContent = String(foundCount);
      document.getElementById('statPotentialMatches').textContent = String(matchCount);
      document.getElementById('statRecovered').textContent = String(recoveredCount);

      const recentGrid = document.getElementById('homeRecentReportsGrid');
      const recent = reports.slice(0, 6);
      if (!recent.length) {
        recentGrid.innerHTML = `<div class="card empty-state" style="grid-column:1/-1"><h3>No reports in Firestore yet</h3><p>Register or login and submit the first Lost or Found item report.</p></div>`;
        return;
      }
      recentGrid.innerHTML = recent.map((r) => this.renderPublicReportCard(r)).join('');
      this.attachReportCardHandlers(recentGrid);
    },

    renderPublicReportCard(r, options = {}) {
      const user = FirebaseStore.getCurrentUser();
      const canClaim = r.type === 'found' && r.stage !== 'Successfully Returned' && (!user || user.role !== 'finder');
      const isOwner = user && user.uid === r.userId;

      return `
        <article class="card report-card" data-report-id="${escapeHtml(r.id)}">
          <div class="report-card-top">
            <div>
              <span class="report-id">${escapeHtml(r.id)}</span>
              <h3 class="report-title">${escapeHtml(r.itemName)}</h3>
            </div>
            <div class="btn-row">
              <span class="badge ${r.type === 'lost' ? 'badge-lost' : 'badge-found'}">${r.type === 'lost' ? 'Lost' : 'Found'}</span>
              ${r.isDemo ? '<span class="badge badge-demo">Sample</span>' : '<span class="badge badge-navy">Firestore</span>'}
            </div>
          </div>

          ${r.photoDataUrl
            ? `<img class="report-thumb" src="${escapeHtml(r.photoDataUrl)}" alt="${escapeHtml(r.itemName)}" />`
            : `<div class="report-thumb-placeholder"><span>No photo attached</span><small>Public-safe summary</small></div>`}

          <div class="report-meta">
            <span><strong>Category:</strong> ${escapeHtml(r.category)}</span>
            <span><strong>Colour:</strong> ${escapeHtml(r.colour)}</span>
            <span><strong>Brand:</strong> ${escapeHtml(r.brand || 'Not specified')}</span>
            <span><strong>Date:</strong> ${escapeHtml(r.date)}</span>
            <span style="grid-column:span 2"><strong>Location:</strong> ${escapeHtml(r.location)}</span>
          </div>

          <p class="report-desc">${escapeHtml(r.description)}</p>

          <div class="report-footer">
            <span class="badge ${this.stageBadgeClass(r.stage)}">${escapeHtml(r.stage)}</span>
            <div class="btn-row">
              <button type="button" class="btn btn-sm btn-outline" data-action="view-report" data-id="${escapeHtml(r.id)}">Details &amp; Tracker</button>
              ${canClaim && !isOwner ? `<button type="button" class="btn btn-sm btn-accent" data-action="claim-found" data-id="${escapeHtml(r.id)}">Claim Item</button>` : ''}
              ${options.showOwnerActions && isOwner && r.stage !== 'Ready for Collection' && r.stage !== 'Successfully Returned' ? `
                <button type="button" class="btn btn-sm btn-outline" data-action="edit-report" data-id="${escapeHtml(r.id)}">Edit</button>
                <button type="button" class="btn btn-sm btn-danger" data-action="withdraw-report" data-id="${escapeHtml(r.id)}">Withdraw</button>
              ` : ''}
            </div>
          </div>
        </article>
      `;
    },

    stageBadgeClass(stage) {
      if (stage === 'Successfully Returned') return 'badge-success';
      if (stage === 'Ready for Collection') return 'badge-purple';
      if (stage === 'Administrator Review' || stage === 'Ownership Verification Pending') return 'badge-warning';
      return 'badge-navy';
    },

    renderTrackerHtml(currentStage) {
      const currentIdx = RECOVERY_STAGES.indexOf(currentStage);
      return `
        <div class="tracker" aria-label="Recovery status tracker">
          ${RECOVERY_STAGES.map((stage, i) => {
            const cls = i < currentIdx ? 'done' : i === currentIdx ? 'current' : '';
            return `
              <div class="tracker-step ${cls}">
                <span class="tracker-dot">${i < currentIdx ? '&#10003;' : i + 1}</span>
                <span>${escapeHtml(stage)}</span>
              </div>
            `;
          }).join('')}
        </div>
      `;
    },

    // ==================== Search View ====================
    renderSearch() {
      const keyword = (document.getElementById('searchKeyword')?.value || '').trim().toLowerCase();
      const category = document.getElementById('searchCategory')?.value || '';
      const location = (document.getElementById('searchLocation')?.value || '').trim().toLowerCase();
      const date = document.getElementById('searchDate')?.value || '';
      const scope = document.getElementById('searchScope')?.value || 'all';

      const grid = document.getElementById('searchResultsGrid');
      const meta = document.getElementById('searchResultsMeta');

      if (this.searchTab === 'matches') {
        grid.className = 'stack-list';
        const matches = FirebaseStore.state.matches.filter((m) => {
          if (scope === 'real' && m.isDemo) return false;
          if (scope === 'demo' && !m.isDemo) return false;
          const lost = FirebaseStore.state.reports.find((r) => r.id === m.lostReportId);
          const found = FirebaseStore.state.reports.find((r) => r.id === m.foundReportId);
          const blob = `${m.id} ${m.itemSummary} ${lost?.location || ''} ${found?.location || ''} ${lost?.colour || ''} ${lost?.brand || ''}`.toLowerCase();
          if (keyword && !blob.includes(keyword)) return false;
          if (category && lost?.category !== category && found?.category !== category) return false;
          if (location && !`${lost?.location || ''} ${found?.location || ''}`.toLowerCase().includes(location)) return false;
          if (date && lost?.date !== date && found?.date !== date) return false;
          return true;
        });

        meta.textContent = `Showing ${matches.length} potential match(es) — private clues and verification answers are hidden.`;
        if (!matches.length) {
          grid.innerHTML = `<div class="card empty-state"><h3>No matching records found</h3><p>Try clearing filters or submitting a new report.</p></div>`;
          return;
        }
        grid.innerHTML = matches.map((m) => this.renderMatchCard(m, { isAdminView: false })).join('');
        this.attachMatchHandlers(grid);
        return;
      }

      grid.className = 'cards-grid';
      const reports = FirebaseStore.state.reports.filter((r) => {
        if (r.withdrawn) return false;
        if (this.searchTab === 'lost' && r.type !== 'lost') return false;
        if (this.searchTab === 'found' && r.type !== 'found') return false;
        if (this.searchTab === 'recovered' && r.stage !== 'Successfully Returned') return false;
        if (scope === 'real' && r.isDemo) return false;
        if (scope === 'demo' && !r.isDemo) return false;
        if (category && r.category !== category) return false;
        if (location && !r.location.toLowerCase().includes(location)) return false;
        if (date && r.date !== date) return false;
        if (keyword) {
          const blob = `${r.id} ${r.itemName} ${r.category} ${r.colour} ${r.brand} ${r.location} ${r.description}`.toLowerCase();
          if (!blob.includes(keyword)) return false;
        }
        return true;
      });

      meta.textContent = `Showing ${reports.length} report(s). Private owner clues and contact details are hidden.`;
      if (!reports.length) {
        grid.innerHTML = `<div class="card empty-state" style="grid-column:1/-1"><h3>No reports match your filters</h3><p>Adjust your search criteria or clear filters.</p></div>`;
        return;
      }
      grid.innerHTML = reports.map((r) => this.renderPublicReportCard(r)).join('');
      this.attachReportCardHandlers(grid);
    },

    // ==================== Match Card & Verification ====================
    renderMatchCard(m, { isAdminView = false } = {}) {
      const user = FirebaseStore.getCurrentUser();
      const lost = FirebaseStore.state.reports.find((r) => r.id === m.lostReportId);
      const found = FirebaseStore.state.reports.find((r) => r.id === m.foundReportId);
      const isLostOwner = user && lost && user.uid === lost.userId;
      const isFinder = user && found && user.uid === found.userId;
      const isStudentClaimant = user && user.role === 'student' && (!m.claimantId || m.claimantId === user.uid);

      const canVerify = !isAdminView && user && user.role !== 'finder' && (isLostOwner || isStudentClaimant) &&
        m.adminDecision !== 'approved' && m.adminDecision !== 'rejected' &&
        (m.verificationStatus === VERIFICATION_STATUSES.NOT_STARTED || m.verificationStatus === VERIFICATION_STATUSES.PENDING || m.adminDecision === 'info_requested');

      const privateLost = isAdminView && lost ? FirebaseStore.state.privateReportsById[lost.id] : null;
      const verificationDoc = isAdminView ? FirebaseStore.state.verificationsById[m.id] : null;
      const adminAnswers = verificationDoc?.claimantAnswers || [];

      return `
        <article class="card match-card" data-match-id="${escapeHtml(m.id)}">
          <div class="match-header">
            <div>
              <span class="report-id">${escapeHtml(m.id)} &bull; ${lost ? escapeHtml(lost.id) : 'Direct Claim'} &harr; ${found ? escapeHtml(found.id) : '—'}</span>
              <h3 class="report-title">${escapeHtml(m.itemSummary)}</h3>
            </div>
            <div class="btn-row">
              ${m.isDemo ? '<span class="badge badge-demo">Sample</span>' : ''}
              <span class="score-pill">${m.score}% Match Confidence</span>
              <span class="badge ${this.verificationBadgeClass(m.verificationStatus)}">${escapeHtml(m.verificationStatus)}</span>
            </div>
          </div>

          <div class="alert alert-info" style="margin-bottom:0.75rem;">
            <strong>Transparent AI Status:</strong> ${escapeHtml(m.imageAnalysis?.label || 'Image Analysis Unavailable')} &mdash; <em>High score is not proof of ownership; verification &amp; admin approval are mandatory.</em>
          </div>

          <div class="match-compare">
            <div class="match-side">
              <h4>Lost Report (${lost ? escapeHtml(lost.id) : 'Direct Claim'})</h4>
              ${lost ? `
                <div><strong>Item:</strong> ${escapeHtml(lost.itemName)} (${escapeHtml(lost.colour)})</div>
                <div><strong>Brand:</strong> ${escapeHtml(lost.brand || 'Not specified')}</div>
                <div><strong>Location:</strong> ${escapeHtml(lost.location)}</div>
                <div><strong>Date/Time:</strong> ${escapeHtml(lost.date)} ${escapeHtml(lost.time)}</div>
                <div><strong>Public Desc:</strong> ${escapeHtml(lost.description)}</div>
              ` : '<p class="muted">Claim initiated directly on Found report.</p>'}
            </div>
            <div class="match-side">
              <h4>Found Report (${found ? escapeHtml(found.id) : '—'})</h4>
              ${found ? `
                <div><strong>Item:</strong> ${escapeHtml(found.itemName)} (${escapeHtml(found.colour)})</div>
                <div><strong>Brand:</strong> ${escapeHtml(found.brand || 'Not specified')}</div>
                <div><strong>Location:</strong> ${escapeHtml(found.location)}</div>
                <div><strong>Date/Time:</strong> ${escapeHtml(found.date)} ${escapeHtml(found.time)}</div>
                <div><strong>Public Desc:</strong> ${escapeHtml(found.description)}</div>
              ` : ''}
            </div>
          </div>

          <div class="breakdown-grid">
            ${(m.breakdown || []).map((b) => `
              <div class="breakdown-item">
                <strong>${escapeHtml(b.criterion)}: ${b.status === 'missing' ? 'Missing' : `${b.earned}/${b.weight}%`}</strong>
                <span class="muted">${escapeHtml(b.detail)}</span>
              </div>
            `).join('')}
          </div>

          ${m.reasons?.length ? `<p class="muted" style="margin:0.3rem 0"><strong>Reasons:</strong> ${escapeHtml(m.reasons.join('; '))}</p>` : ''}
          ${m.differences?.length ? `<p class="muted" style="margin:0.3rem 0"><strong>Differences:</strong> ${escapeHtml(m.differences.join('; '))}</p>` : ''}
          ${m.missingFields?.length ? `<p class="muted" style="margin:0.3rem 0"><strong>Missing Data (Normalized):</strong> ${escapeHtml(m.missingFields.join(', '))}</p>` : ''}

          ${isAdminView ? `
            <div class="alert alert-warning" style="margin-top:0.75rem;">
              <strong>Administrator-Only Verification Review:</strong><br/>
              <strong>Owner Private Clues:</strong> ${privateLost ? escapeHtml(privateLost.identifyingInfo || 'None provided') : 'No linked lost report private clues'}<br/>
              <strong>Claimant (${escapeHtml(m.claimantName || 'Not claimed yet')}):</strong>
              ${adminAnswers.length
                ? `<ul>${adminAnswers.map((ans, idx) => `<li><em>Q${idx + 1}:</em> ${escapeHtml(ans)}</li>`).join('')}</ul>`
                : 'No verification answers submitted yet.'}
              ${m.verificationSummary ? `<div><strong>Agent Assessment:</strong> ${escapeHtml(m.verificationSummary)}</div>` : ''}
              ${m.adminNote ? `<div><strong>Admin Note:</strong> ${escapeHtml(m.adminNote)}</div>` : ''}
            </div>
            <div class="btn-row" style="margin-top:0.65rem;">
              <button type="button" class="btn btn-sm btn-success" data-admin-decision="approved" data-match-id="${escapeHtml(m.id)}">Approve Claim</button>
              <button type="button" class="btn btn-sm btn-danger" data-admin-decision="rejected" data-match-id="${escapeHtml(m.id)}">Reject Claim</button>
              <button type="button" class="btn btn-sm btn-outline" data-admin-decision="info_requested" data-match-id="${escapeHtml(m.id)}">Request Info</button>
              <button type="button" class="btn btn-sm btn-navy" data-admin-decision="returned" data-match-id="${escapeHtml(m.id)}">Mark Returned</button>
            </div>
          ` : `
            ${isFinder ? `<p class="muted"><strong>Finder Privacy Notice:</strong> Claimant verification answers are hidden to protect owner privacy. Handover status: <strong>${escapeHtml(m.finderHandoverStatus)}</strong>.</p>` : ''}
            ${m.adminNote ? `<p class="muted"><strong>Admin Update:</strong> ${escapeHtml(m.adminNote)}</p>` : ''}
            <div class="btn-row" style="margin-top:0.6rem;">
              ${canVerify ? `<button type="button" class="btn btn-sm btn-accent" data-action="start-verify" data-match-id="${escapeHtml(m.id)}">Claim &amp; Verify Ownership</button>` : ''}
            </div>
          `}
        </article>
      `;
    },

    verificationBadgeClass(status) {
      if (status === VERIFICATION_STATUSES.PASSED) return 'badge-success';
      if (status === VERIFICATION_STATUSES.FAILED) return 'badge-danger';
      if (status === VERIFICATION_STATUSES.MANUAL_REVIEW || status === VERIFICATION_STATUSES.PENDING) return 'badge-warning';
      return 'badge-muted';
    },

    // ==================== My Reports View ====================
    renderMyReports() {
      const user = FirebaseStore.getCurrentUser();
      const gate = document.getElementById('myReportsAuthGate');
      const content = document.getElementById('myReportsContent');

      if (!user) {
        gate.classList.remove('hidden');
        content.classList.add('hidden');
        return;
      }

      gate.classList.add('hidden');
      content.classList.remove('hidden');

      const reportsList = document.getElementById('myReportsList');
      const matchesList = document.getElementById('myMatchesList');
      reportsList.classList.toggle('hidden', this.myTab !== 'reports');
      matchesList.classList.toggle('hidden', this.myTab !== 'matches');

      const myReports = FirebaseStore.state.reports.filter((r) => r.userId === user.uid && !r.withdrawn);
      if (!myReports.length) {
        reportsList.innerHTML = `<div class="card empty-state" style="grid-column:1/-1"><h3>You haven't submitted any reports yet</h3><p>Use Report Lost or Report Found to submit an item.</p></div>`;
      } else {
        reportsList.innerHTML = myReports.map((r) => this.renderPublicReportCard(r, { showOwnerActions: true })).join('');
        this.attachReportCardHandlers(reportsList);
      }

      const myReportIds = new Set(myReports.map((r) => r.id));
      const myMatches = FirebaseStore.state.matches.filter(
        (m) => myReportIds.has(m.lostReportId) || myReportIds.has(m.foundReportId) || m.claimantId === user.uid
      );

      if (!myMatches.length) {
        matchesList.innerHTML = `<div class="card empty-state"><h3>No potential matches for your reports yet</h3><p>When our Matching Agent finds a candidate, it will appear here for verification.</p></div>`;
      } else {
        matchesList.innerHTML = myMatches.map((m) => this.renderMatchCard(m, { isAdminView: false })).join('');
        this.attachMatchHandlers(matchesList);
      }
    },

    // ==================== Notifications View ====================
    renderNotifications() {
      const user = FirebaseStore.getCurrentUser();
      const container = document.getElementById('notificationsList');
      if (!user) {
        container.innerHTML = `<div class="card empty-state"><h3>Sign in to view your notifications</h3><p>In-app notifications notify you of matches, verification steps, and collection updates.</p></div>`;
        return;
      }
      const list = FirebaseStore.state.notifications;
      if (!list.length) {
        container.innerHTML = `<div class="card empty-state"><h3>No notifications yet</h3><p>You're all caught up.</p></div>`;
        return;
      }
      container.innerHTML = list.map((n) => `
        <article class="card notif-card ${n.read ? '' : 'unread'}">
          <div>
            <div class="btn-row" style="margin-bottom:0.25rem;">
              <strong>${escapeHtml(n.title)}</strong>
              ${n.read ? '' : '<span class="badge badge-purple">New</span>'}
              ${n.reportId ? `<span class="report-id">${escapeHtml(n.reportId)}</span>` : ''}
            </div>
            <p style="margin:0 0 0.35rem">${escapeHtml(n.message)}</p>
            <small class="muted">${escapeHtml(formatDateTime(n.createdAt))}</small>
          </div>
          <div class="btn-row">
            ${!n.read ? `<button type="button" class="btn btn-sm btn-outline" data-mark-read="${escapeHtml(n.id)}">Mark Read</button>` : ''}
            ${n.reportId ? `<button type="button" class="btn btn-sm btn-accent" data-action="view-report" data-id="${escapeHtml(n.reportId)}">Open Report</button>` : ''}
          </div>
        </article>
      `).join('');

      container.querySelectorAll('[data-mark-read]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          try {
            await FirebaseStore.markNotificationRead(btn.dataset.markRead);
          } catch (err) {
            this.toast(`Could not update notification: ${err?.message || err}`, 'error');
          }
        });
      });
      this.attachReportCardHandlers(container);
    },

    async markAllNotificationsRead() {
      const user = FirebaseStore.getCurrentUser();
      if (!user) return;
      try {
        await FirebaseStore.markAllNotificationsRead(FirebaseStore.state.notifications);
        this.toast('All notifications marked as read.', 'success');
      } catch (err) {
        this.toast(`Failed to update notifications: ${err?.message || err}`, 'error');
      }
    },

    // ==================== Admin Dashboard ====================
    renderAdmin() {
      const user = FirebaseStore.getCurrentUser();
      const denied = document.getElementById('adminAccessDenied');
      const content = document.getElementById('adminContent');
      const seedBtn = document.getElementById('adminSeedSamplesBtn');
      const isAdmin = Boolean(user && user.role === 'admin');

      seedBtn?.classList.toggle('hidden', !isAdmin);
      if (!isAdmin) {
        denied.classList.remove('hidden');
        content.classList.add('hidden');
        return;
      }
      denied.classList.add('hidden');
      content.classList.remove('hidden');

      const reports = FirebaseStore.state.reports.filter((r) => !r.withdrawn);
      const matches = FirebaseStore.state.matches;
      document.getElementById('adminStatUsers').textContent = String(FirebaseStore.state.users.length);
      document.getElementById('adminStatLost').textContent = String(reports.filter((r) => r.type === 'lost').length);
      document.getElementById('adminStatFound').textContent = String(reports.filter((r) => r.type === 'found').length);
      document.getElementById('adminStatMatches').textContent = String(matches.length);
      document.getElementById('adminStatPending').textContent = String(matches.filter((m) => m.adminDecision === 'pending').length);
      document.getElementById('adminStatRecovered').textContent = String(reports.filter((r) => r.stage === 'Successfully Returned').length);

      ['claims', 'reports', 'history', 'users'].forEach((tab) => {
        document.getElementById(`adminTab-${tab}`)?.classList.toggle('hidden', this.adminTab !== tab);
      });

      if (this.adminTab === 'claims') {
        const list = document.getElementById('adminMatchesList');
        if (!matches.length) {
          list.innerHTML = `<div class="card empty-state"><h3>No potential matches yet</h3></div>`;
        } else {
          list.innerHTML = matches.map((m) => this.renderMatchCard(m, { isAdminView: true })).join('');
          this.attachAdminMatchHandlers(list);
        }
      }

      if (this.adminTab === 'reports') {
        const q = (document.getElementById('adminFilterSearch')?.value || '').trim().toLowerCase();
        const type = document.getElementById('adminFilterType')?.value || '';
        const cat = document.getElementById('adminFilterCategory')?.value || '';
        const loc = (document.getElementById('adminFilterLocation')?.value || '').trim().toLowerCase();
        const date = document.getElementById('adminFilterDate')?.value || '';

        const filtered = reports.filter((r) => {
          if (type && r.type !== type) return false;
          if (cat && r.category !== cat) return false;
          if (loc && !r.location.toLowerCase().includes(loc)) return false;
          if (date && r.date !== date) return false;
          if (q && !`${r.id} ${r.itemName} ${r.userName} ${r.location}`.toLowerCase().includes(q)) return false;
          return true;
        });

        const list = document.getElementById('adminReportsList');
        list.innerHTML = filtered.map((r) => {
          const priv = FirebaseStore.state.privateReportsById[r.id];
          return `
            <article class="card">
              <div class="match-header">
                <div>
                  <span class="report-id">${escapeHtml(r.id)} &bull; ${escapeHtml(r.type.toUpperCase())} &bull; By ${escapeHtml(r.userName)}</span>
                  <h3 class="report-title">${escapeHtml(r.itemName)} (${escapeHtml(r.colour)})</h3>
                </div>
                <div class="btn-row">
                  ${r.isDemo ? '<span class="badge badge-demo">Sample</span>' : ''}
                  <span class="badge ${this.stageBadgeClass(r.stage)}">${escapeHtml(r.stage)}</span>
                </div>
              </div>
              <p class="muted" style="margin:0 0 0.5rem"><strong>Category:</strong> ${escapeHtml(r.category)} | <strong>Location:</strong> ${escapeHtml(r.location)} | <strong>Date:</strong> ${escapeHtml(r.date)}</p>
              ${r.type === 'lost' ? `<p class="muted" style="margin:0 0 0.5rem"><strong>Private Owner Clues (Admin Only):</strong> ${escapeHtml(priv?.identifyingInfo || '—')}</p>` : ''}
              <p class="muted" style="margin:0 0 0.65rem"><strong>Preferred Contact (Admin Only):</strong> ${escapeHtml(priv?.contactMethod || '—')}</p>
              <div class="btn-row">
                <label style="font-size:0.84rem;font-weight:600;">Update Stage:
                  <select class="admin-stage-select" data-report-id="${escapeHtml(r.id)}" style="width:auto;display:inline-block;margin-left:0.35rem;">
                    ${RECOVERY_STAGES.map((st) => `<option value="${escapeHtml(st)}" ${r.stage === st ? 'selected' : ''}>${escapeHtml(st)}</option>`).join('')}
                  </select>
                </label>
                <button type="button" class="btn btn-sm btn-outline" data-action="view-report" data-id="${escapeHtml(r.id)}">Full Timeline</button>
              </div>
            </article>
          `;
        }).join('') || `<div class="card empty-state"><h3>No matching reports</h3></div>`;

        list.querySelectorAll('.admin-stage-select').forEach((sel) => {
          sel.addEventListener('change', async () => {
            const rep = FirebaseStore.state.reports.find((x) => x.id === sel.dataset.reportId);
            if (!rep) return;
            try {
              await NotificationRecoveryAgent.advanceReportStage(rep, sel.value, user.name, `Stage manually updated to ${sel.value}.`);
              await NotificationRecoveryAgent.pushNotification({
                userId: rep.userId,
                title: `Status Update: ${rep.id}`,
                message: `Administrator updated your report (${rep.itemName}) status to: ${sel.value}.`,
                reportId: rep.id
              });
              this.toast(`Updated ${rep.id} to "${sel.value}".`, 'success');
            } catch (err) {
              this.toast(`Stage update failed: ${err?.message || err}`, 'error');
            }
          });
        });
        this.attachReportCardHandlers(list);
      }

      if (this.adminTab === 'history') {
        const hist = document.getElementById('adminHistoryList');
        hist.innerHTML = FirebaseStore.state.agentLogs.map((l) => `
          <div class="timeline-item">
            <time>${escapeHtml(formatDateTime(l.at))} &bull; <strong>${escapeHtml(l.agent)}</strong></time>
            <div><strong>${escapeHtml(l.action)}:</strong> ${escapeHtml(l.detail)}</div>
          </div>
        `).join('') || '<p class="muted">No agent logs yet.</p>';
      }

      if (this.adminTab === 'users') {
        const tbody = document.getElementById('adminUsersTableBody');
        tbody.innerHTML = FirebaseStore.state.users.map((u) => {
          const count = FirebaseStore.state.reports.filter((r) => r.userId === u.uid && !r.withdrawn).length;
          return `
            <tr>
              <td>${escapeHtml(u.name)}</td>
              <td>${escapeHtml(u.email)}</td>
              <td><span class="badge badge-navy">${escapeHtml(u.role)}</span></td>
              <td><code>${escapeHtml(u.uid)}</code></td>
              <td>${count}</td>
            </tr>
          `;
        }).join('');
      }
    },

    // ==================== Interactive Card & Modal Handlers ====================
    attachReportCardHandlers(container) {
      container.querySelectorAll('[data-action="view-report"]').forEach((btn) => {
        btn.addEventListener('click', () => this.openReportDetailsModal(btn.dataset.id));
      });
      container.querySelectorAll('[data-action="claim-found"]').forEach((btn) => {
        btn.addEventListener('click', () => this.openClaimFoundModal(btn.dataset.id));
      });
      container.querySelectorAll('[data-action="edit-report"]').forEach((btn) => {
        btn.addEventListener('click', () => this.openEditReportModal(btn.dataset.id));
      });
      container.querySelectorAll('[data-action="withdraw-report"]').forEach((btn) => {
        btn.addEventListener('click', () => {
          this.openConfirmModal('Withdraw Report', `Are you sure you want to withdraw report ${btn.dataset.id}?`, async () => {
            const rep = FirebaseStore.state.reports.find((r) => r.id === btn.dataset.id);
            const user = FirebaseStore.getCurrentUser();
            if (rep && user && (rep.userId === user.uid || user.role === 'admin')) {
              await FirebaseStore.updatePublicReport(rep.id, { withdrawn: true });
              this.toast(`Report ${rep.id} withdrawn.`, 'info');
            }
          });
        });
      });
    },

    attachMatchHandlers(container) {
      container.querySelectorAll('[data-action="start-verify"]').forEach((btn) => {
        btn.addEventListener('click', () => this.openVerificationModal(btn.dataset.matchId));
      });
    },

    attachAdminMatchHandlers(container) {
      container.querySelectorAll('[data-admin-decision]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const user = FirebaseStore.getCurrentUser();
          if (!user || user.role !== 'admin') {
            this.toast('Administrator authorization required.', 'error');
            return;
          }
          const match = FirebaseStore.state.matches.find((m) => m.id === btn.dataset.matchId);
          if (!match) return;
          this.openAdminDecisionModal(match, btn.dataset.adminDecision);
        });
      });
    },

    openReportDetailsModal(reportId) {
      const r = FirebaseStore.state.reports.find((x) => x.id === reportId);
      if (!r) return;
      const user = FirebaseStore.getCurrentUser();
      const canSeePrivate = user && (user.role === 'admin' || user.uid === r.userId);
      const priv = canSeePrivate ? FirebaseStore.state.privateReportsById[r.id] : null;
      const isFinder = user && user.uid === r.userId && r.type === 'found';

      this.openModal(`Report Details: ${r.id}`, `
        <div class="btn-row">
          <span class="badge ${r.type === 'lost' ? 'badge-lost' : 'badge-found'}">${r.type.toUpperCase()}</span>
          <span class="badge ${this.stageBadgeClass(r.stage)}">${escapeHtml(r.stage)}</span>
          ${r.isDemo ? '<span class="badge badge-demo">Sample</span>' : ''}
        </div>
        ${r.photoDataUrl ? `<img src="${escapeHtml(r.photoDataUrl)}" alt="${escapeHtml(r.itemName)}" style="max-height:220px;border-radius:8px;object-fit:contain;background:#f1f5f9;" />` : ''}
        <div class="report-meta">
          <span><strong>Item:</strong> ${escapeHtml(r.itemName)}</span>
          <span><strong>Category:</strong> ${escapeHtml(r.category)}</span>
          <span><strong>Colour:</strong> ${escapeHtml(r.colour)}</span>
          <span><strong>Brand:</strong> ${escapeHtml(r.brand || 'Not specified')}</span>
          <span><strong>Date &amp; Time:</strong> ${escapeHtml(r.date)} at ${escapeHtml(r.time)}</span>
          <span><strong>Location:</strong> ${escapeHtml(r.location)}</span>
        </div>
        <p><strong>Public Description:</strong> ${escapeHtml(r.description)}</p>
        ${canSeePrivate ? `
          <div class="alert alert-info">
            <strong>Restricted Info (Owner / Admin Only):</strong><br/>
            ${r.type === 'lost' ? `<strong>Private Clues:</strong> ${escapeHtml(priv?.identifyingInfo || '—')}<br/>` : ''}
            <strong>Preferred Contact:</strong> ${escapeHtml(priv?.contactMethod || '—')}
          </div>
        ` : `<p class="muted">Private identifying details and contact information are hidden for safety.</p>`}
        ${isFinder ? `
          <div class="form-group">
            <label for="finderHandoverInput">Handover Coordination Note for Administrator</label>
            <input type="text" id="finderHandoverInput" value="${escapeHtml(r.finderHandoverNote || '')}" placeholder="e.g. Dropped off at Main Gate Security Desk" />
            <button type="button" class="btn btn-sm btn-accent" id="saveFinderHandoverBtn" style="align-self:flex-start;margin-top:0.35rem;">Update Handover Note</button>
          </div>
        ` : ''}
        <div>
          <strong>7-Stage Recovery Progress</strong>
          ${this.renderTrackerHtml(r.stage)}
        </div>
        <div>
          <strong>Status History</strong>
          <div class="timeline-list">
            ${(r.history || []).map((h) => `
              <div class="timeline-item">
                <time>${escapeHtml(formatDateTime(h.at))} &bull; ${escapeHtml(h.actor)}</time>
                <div><strong>${escapeHtml(h.stage)}:</strong> ${escapeHtml(h.note)}</div>
              </div>
            `).join('')}
          </div>
        </div>
      `);

      document.getElementById('saveFinderHandoverBtn')?.addEventListener('click', async () => {
        const note = document.getElementById('finderHandoverInput').value.trim();
        await FirebaseStore.updatePublicReport(r.id, { finderHandoverNote: note });
        this.toast('Handover coordination note saved to Firestore.', 'success');
      });
    },

    async openClaimFoundModal(foundId) {
      const user = FirebaseStore.getCurrentUser();
      if (!user) {
        this.toast('Please sign in as a Student / General User to claim an item.', 'warning');
        this.openAuthModal('login');
        return;
      }
      if (user.role === 'finder') {
        this.toast('Finder accounts cannot submit ownership claims.', 'error');
        return;
      }

      const existingMatch = FirebaseStore.state.matches.find((m) => {
        if (m.foundReportId !== foundId) return false;
        const lost = FirebaseStore.state.reports.find((r) => r.id === m.lostReportId);
        return (lost && lost.userId === user.uid) || m.claimantId === user.uid;
      });

      if (existingMatch) {
        this.openVerificationModal(existingMatch.id);
        return;
      }

      const found = FirebaseStore.state.reports.find((r) => r.id === foundId);
      if (!found) return;
      const matchId = generateUniqueId('MATCH');
      const directMatch = {
        id: matchId,
        lostReportId: '',
        foundReportId: found.id,
        lostOwnerId: '',
        foundOwnerId: found.userId || '',
        itemSummary: `${found.itemName} (${found.category})`,
        score: 0,
        breakdown: [],
        reasons: ['Direct claim initiated from Search Items'],
        differences: [],
        missingFields: [],
        imageAnalysis: { available: false, label: 'Image Analysis Unavailable (Direct Claim)' },
        isProofOfOwnership: false,
        verificationStatus: VERIFICATION_STATUSES.PENDING,
        questions: VerificationAgent.generateQuestions(found),
        claimantId: user.uid,
        claimantName: user.name,
        verificationSummary: '',
        adminDecision: 'pending',
        adminNote: '',
        finderHandoverStatus: 'Pending Verification',
        isDemo: false,
        createdAt: new Date().toISOString()
      };
      await FirebaseStore.saveMatch(directMatch);
      this.openVerificationModal(matchId);
    },

    openVerificationModal(matchId) {
      const user = FirebaseStore.getCurrentUser();
      if (!user) {
        this.openAuthModal('login');
        return;
      }
      const match = FirebaseStore.state.matches.find((m) => m.id === matchId);
      if (!match) return;
      const questions = match.questions?.length ? match.questions : VerificationAgent.generateQuestions();

      this.openModal(`Ownership Verification: ${match.id}`, `
        <div class="alert alert-info">
          <strong>Private Verification:</strong> Your answers are saved in the restricted <code>verifications</code> Firestore collection accessible ONLY to you and Administrators — never to finders or public users. Never enter passwords, PINs, OTPs, or government ID numbers.
        </div>
        <form id="verificationForm" class="form-card">
          ${questions.map((q, idx) => `
            <div class="form-group">
              <label for="vq-${idx}">Question ${idx + 1}: ${escapeHtml(q)} <span class="req">*</span></label>
              <textarea id="vq-${idx}" rows="2" required placeholder="Provide specific non-sensitive details..."></textarea>
            </div>
          `).join('')}
          <span class="field-error" id="verifyFormErr"></span>
          <div class="form-actions">
            <button type="submit" class="btn btn-accent">Submit Verification Answers</button>
          </div>
        </form>
      `);

      document.getElementById('verificationForm')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const answers = questions.map((_, idx) => document.getElementById(`vq-${idx}`).value.trim());
        if (answers.some((a) => a.length < 3)) {
          document.getElementById('verifyFormErr').textContent = 'Please answer all verification questions thoroughly.';
          return;
        }
        try {
          const evalRes = await VerificationAgent.evaluateSubmission(FirebaseStore.state, match, user, answers);
          this.closeModal();
          this.toast(`Verification saved (${evalRes.status}) and sent to Administrator review.`, 'success');
        } catch (err) {
          document.getElementById('verifyFormErr').textContent = `Could not submit verification: ${err?.message || err}`;
        }
      });
    },

    openAdminDecisionModal(match, decision) {
      const labels = {
        approved: 'Approve Claim & Ready for Collection',
        rejected: 'Reject Claim',
        info_requested: 'Request Additional Information',
        returned: 'Mark Item as Successfully Returned'
      };
      this.openModal(labels[decision] || 'Administrator Decision', `
        <p>Match <strong>${escapeHtml(match.id)}</strong> &mdash; ${escapeHtml(match.itemSummary)}</p>
        <form id="adminDecisionForm" class="form-card">
          <div class="form-group">
            <label for="adminDecisionNote">Note / Collection Instructions</label>
            <textarea id="adminDecisionNote" rows="3" placeholder="e.g. Collect at Main Campus Security Desk between 9 AM and 5 PM with college ID card."></textarea>
          </div>
          <div class="form-actions">
            <button type="submit" class="btn btn-accent">Confirm Action</button>
          </div>
        </form>
      `);

      document.getElementById('adminDecisionForm')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const note = document.getElementById('adminDecisionNote').value.trim();
        const adminUser = FirebaseStore.getCurrentUser();
        try {
          await NotificationRecoveryAgent.onAdminDecision(FirebaseStore.state, match, decision, note, adminUser);
          this.closeModal();
          this.toast(`Administrator action saved for ${match.id}.`, 'success');
        } catch (err) {
          this.toast(`Action failed: ${err?.message || err}`, 'error');
        }
      });
    },

    openEditReportModal(reportId) {
      const r = FirebaseStore.state.reports.find((x) => x.id === reportId);
      const user = FirebaseStore.getCurrentUser();
      if (!r || !user || (r.userId !== user.uid && user.role !== 'admin')) return;

      this.openModal(`Edit Report: ${r.id}`, `
        <form id="editReportForm" class="form-card">
          <div class="form-group">
            <label for="editItemName">Item Name</label>
            <input type="text" id="editItemName" value="${escapeHtml(r.itemName)}" required />
          </div>
          <div class="form-group">
            <label for="editColour">Colour</label>
            <input type="text" id="editColour" value="${escapeHtml(r.colour)}" required />
          </div>
          <div class="form-group">
            <label for="editBrand">Brand</label>
            <input type="text" id="editBrand" value="${escapeHtml(r.brand || '')}" />
          </div>
          <div class="form-group">
            <label for="editLocation">Location</label>
            <input type="text" id="editLocation" value="${escapeHtml(r.location)}" required />
          </div>
          <div class="form-group">
            <label for="editDescription">General Description</label>
            <textarea id="editDescription" rows="3" required>${escapeHtml(r.description)}</textarea>
          </div>
          <div class="form-actions">
            <button type="submit" class="btn btn-accent">Save &amp; Re-run Matching</button>
          </div>
        </form>
      `);

      document.getElementById('editReportForm')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const desc = document.getElementById('editDescription').value.trim();
        if (containsSensitivePII(desc)) {
          this.toast('Remove phone numbers, emails, or ID numbers from description.', 'error');
          return;
        }
        const updates = {
          itemName: document.getElementById('editItemName').value.trim(),
          colour: document.getElementById('editColour').value.trim(),
          brand: document.getElementById('editBrand').value.trim(),
          location: document.getElementById('editLocation').value.trim(),
          description: desc
        };
        await FirebaseStore.updatePublicReport(r.id, updates);
        await MatchingAgent.runForReport(FirebaseStore.state, { ...r, ...updates });
        this.closeModal();
        this.toast(`Report ${r.id} updated in Firestore and re-evaluated.`, 'success');
      });
    },

    openArchitectureModal() {
      this.openModal('Firebase Architecture & Admin Setup', `
        <div class="alert alert-info">
          <strong>Live Backend Connected:</strong> Firebase Email/Password Authentication + Cloud Firestore (<code>findit-ai-d9c08</code>).
        </div>
        <h4>How Data Privacy Works</h4>
        <ul>
          <li><code>publicReports</code>: Public-safe item details only (never private clues or contact methods).</li>
          <li><code>privateReports</code>: Restricted owner clues &amp; preferred contact (accessible only to report owner &amp; Admins).</li>
          <li><code>verifications</code>: Claimant verification answers (accessible only to claimant &amp; Admins; hidden from Finders).</li>
          <li><code>notifications</code> &amp; <code>agentLogs</code>: Real-time Firestore sync across devices.</li>
        </ul>
        <h4>How to Set an Administrator Account</h4>
        <ol>
          <li>Register normally in the app using Email &amp; Password.</li>
          <li>Open Firebase Console &rarr; <strong>Firestore Database</strong> &rarr; <code>users/{your-uid}</code>.</li>
          <li>Change the <code>role</code> field from <code>"student"</code> to <code>"admin"</code> and refresh the page.</li>
          <li>Deploy <code>firestore.rules</code> to enforce these permissions server-side.</li>
        </ol>
        <h4>AI Capability Note</h4>
        <p class="muted">Matching uses the transparent rule-based <code>MatchingAgent</code>. Image Intelligence (Gemini Vision) remains honestly marked unavailable until connected to a server-side Cloud Function so API keys are never exposed in frontend code.</p>
      `);
    },

    openConfirmModal(title, message, onConfirm) {
      this.openModal(title, `
        <p>${escapeHtml(message)}</p>
        <div class="btn-row">
          <button type="button" class="btn btn-danger" id="confirmModalYesBtn">Confirm</button>
          <button type="button" class="btn btn-outline" id="confirmModalNoBtn">Cancel</button>
        </div>
      `);
      document.getElementById('confirmModalYesBtn')?.addEventListener('click', async () => {
        this.closeModal();
        await onConfirm();
      });
      document.getElementById('confirmModalNoBtn')?.addEventListener('click', () => this.closeModal());
    },

    openModal(title, bodyHtml) {
      document.getElementById('modalTitle').textContent = title;
      document.getElementById('modalBody').innerHTML = bodyHtml;
      document.getElementById('modalBackdrop').classList.remove('hidden');
    },

    closeModal() {
      document.getElementById('modalBackdrop')?.classList.add('hidden');
    },

    toast(message, type = 'info') {
      const container = document.getElementById('toastContainer');
      if (!container) return;
      const el = document.createElement('div');
      el.className = `toast ${type}`;
      el.innerHTML = `<span>${escapeHtml(message)}</span>`;
      container.appendChild(el);
      setTimeout(() => {
        el.remove();
      }, 4200);
    }
  };

  global.FindItApp = {
    CATEGORIES,
    RECOVERY_STAGES,
    VERIFICATION_STATUSES,
    containsSensitivePII,
    MatchingAgent,
    VerificationAgent,
    NotificationRecoveryAgent,
    FirebaseStore,
    AppUI
  };

  if (typeof document !== 'undefined') {
    document.addEventListener('DOMContentLoaded', () => AppUI.init());
  }
})(typeof window !== 'undefined' ? window : globalThis);
