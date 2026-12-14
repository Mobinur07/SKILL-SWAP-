/**
 * SkillSwap — Single Source of Truth Domain & State Layer
 *
 * Centralizes all booking, cancellation, completion, rating, offer creation,
 * slot availability, and credit ledger rules so balances, slots, and statuses
 * can never fall out of sync.
 */
(function (global) {
  'use strict';

  const Seed = global.SkillSwapSeed;
  const MINUTE_MS = 60 * 1000;

  function cloneState(state) {
    return JSON.parse(JSON.stringify(state));
  }

  function ok(state, data, message) {
    return { ok: true, state, data: data || null, message: message || '' };
  }

  function fail(error, code) {
    return { ok: false, error, code: code || 'VALIDATION_ERROR' };
  }

  /**
   * Validates persisted state structure before accepting it from localStorage.
   */
  function isValidState(candidate) {
    return (
      candidate &&
      typeof candidate === 'object' &&
      candidate.version === 1 &&
      Array.isArray(candidate.members) &&
      candidate.members.length > 0 &&
      Array.isArray(candidate.offers) &&
      Array.isArray(candidate.bookings) &&
      Array.isArray(candidate.ledger)
    );
  }

  function loadState(nowMs = Date.now()) {
    try {
      const raw = global.localStorage.getItem(Seed.STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (isValidState(parsed)) {
          return parsed;
        }
      }
    } catch (_err) {
      // Fall back to fresh seed data if storage is unavailable or corrupted
    }
    const fresh = Seed.createSeedState(nowMs);
    saveState(fresh);
    return fresh;
  }

  function saveState(state) {
    try {
      global.localStorage.setItem(Seed.STORAGE_KEY, JSON.stringify(state));
    } catch (_err) {
      // Ignore storage quota/access errors gracefully
    }
    return state;
  }

  function resetState(nowMs = Date.now()) {
    const fresh = Seed.createSeedState(nowMs);
    saveState(fresh);
    return fresh;
  }

  function setActiveMember(state, memberId) {
    const exists = state.members.some((m) => m.id === memberId);
    if (!exists) return fail('Selected demo member was not found.', 'MEMBER_NOT_FOUND');
    const next = cloneState(state);
    next.activeMemberId = memberId;
    saveState(next);
    return ok(next, { activeMemberId: memberId });
  }

  function setRollNumber(state, rollNumber) {
    const trimmed = String(rollNumber || '').trim();
    if (!trimmed) {
      return fail('Roll number cannot be empty.', 'INVALID_ROLL_NUMBER');
    }
    const next = cloneState(state);
    next.rollNumber = trimmed;
    saveState(next);
    return ok(next, { rollNumber: trimmed }, `Roll number updated to ${trimmed}.`);
  }

  function getMemberById(state, memberId) {
    return state.members.find((m) => m.id === memberId) || null;
  }

  function getActiveMember(state) {
    return getMemberById(state, state.activeMemberId) || state.members[0];
  }

  /**
   * Credit Integrity Rule:
   * A member's balance ALWAYS equals startingCredits (10) + sum of their ledger entries.
   */
  function getMemberBalance(state, memberId) {
    const member = getMemberById(state, memberId);
    const starting = member ? member.startingCredits : Seed.STARTING_CREDITS;
    const ledgerSum = state.ledger
      .filter((entry) => entry.memberId === memberId)
      .reduce((acc, entry) => acc + entry.amount, 0);
    return starting + ledgerSum;
  }

  function getMemberLedger(state, memberId) {
    return state.ledger
      .filter((entry) => entry.memberId === memberId)
      .slice()
      .sort((a, b) => b.timestampMs - a.timestampMs);
  }

  function getActiveBookingsForLearner(state, learnerId) {
    return state.bookings
      .filter((b) => b.learnerId === learnerId && b.status === 'Booked')
      .slice()
      .sort((a, b) => a.startMs - b.startMs);
  }

  function getLearnerBookings(state, learnerId) {
    return state.bookings
      .filter((b) => b.learnerId === learnerId)
      .slice()
      .sort((a, b) => b.startMs - a.startMs);
  }

  function getMentorBookings(state, mentorId) {
    return state.bookings
      .filter((b) => b.mentorId === mentorId)
      .slice()
      .sort((a, b) => a.startMs - b.startMs);
  }

  /**
   * Computes real-time average rating & total rating count from initial seed
   * ratings plus all learner-submitted ratings on completed sessions.
   */
  function getOfferRating(state, offer) {
    const ratedBookings = state.bookings.filter(
      (b) => b.offerId === offer.id && b.status === 'Completed' && typeof b.rating === 'number'
    );
    const bookingSum = ratedBookings.reduce((sum, b) => sum + b.rating, 0);
    const totalCount = (offer.seedRatingCount || 0) + ratedBookings.length;
    const totalSum = (offer.seedRatingSum || 0) + bookingSum;
    const average = totalCount > 0 ? Number((totalSum / totalCount).toFixed(2)) : 0;
    return {
      average,
      count: totalCount,
    };
  }

  function getOpenFutureSlots(offer, nowMs = Date.now()) {
    return offer.slots
      .filter((s) => s.bookedByBookingId === null && s.startMs > nowMs)
      .slice()
      .sort((a, b) => a.startMs - b.startMs);
  }

  function getOfferViewModel(state, offer, nowMs = Date.now()) {
    const mentor = getMemberById(state, offer.mentorId);
    const ratingInfo = getOfferRating(state, offer);
    const openSlots = getOpenFutureSlots(offer, nowMs);
    const sortedSlots = offer.slots.slice().sort((a, b) => a.startMs - b.startMs);

    return {
      ...offer,
      mentorName: mentor ? mentor.name : 'Unknown Mentor',
      mentorInitials: mentor ? mentor.initials : '??',
      mentorAccent: mentor ? mentor.accentColor : '#4f46e5',
      mentorDepartment: mentor ? mentor.department : '',
      averageRating: ratingInfo.average,
      ratingCount: ratingInfo.count,
      openSlotsCount: openSlots.length,
      isFullyBooked: openSlots.length === 0,
      openSlots,
      sortedSlots,
    };
  }

  /**
   * Simultaneous live search, category filter, level filter, and sorting.
   */
  function filterAndSortOffers(
    state,
    { search = '', category = 'All', level = 'All', sortBy = 'rating_desc', nowMs = Date.now() } = {}
  ) {
    const query = String(search || '').trim().toLowerCase();

    const list = state.offers
      .map((offer) => getOfferViewModel(state, offer, nowMs))
      .filter((vm) => {
        if (category && category !== 'All' && vm.category !== category) {
          return false;
        }
        if (level && level !== 'All' && vm.level !== level) {
          return false;
        }
        if (query) {
          const titleMatch = vm.title.toLowerCase().includes(query);
          const mentorMatch = vm.mentorName.toLowerCase().includes(query);
          const categoryMatch = vm.category.toLowerCase().includes(query);
          if (!titleMatch && !mentorMatch && !categoryMatch) {
            return false;
          }
        }
        return true;
      });

    list.sort((a, b) => {
      switch (sortBy) {
        case 'cost_asc':
          return a.creditCost - b.creditCost || b.averageRating - a.averageRating;
        case 'cost_desc':
          return b.creditCost - a.creditCost || b.averageRating - a.averageRating;
        case 'rating_asc':
          return a.averageRating - b.averageRating || a.creditCost - b.creditCost;
        case 'rating_desc':
        default:
          return b.averageRating - a.averageRating || a.creditCost - b.creditCost;
      }
    });

    return list;
  }

  /**
   * Recommends open offers from categories the learner has previously booked
   * (excluding the learner's own offers and fully booked offers).
   */
  function getRecommendationsForMember(state, memberId, nowMs = Date.now()) {
    const memberBookings = state.bookings.filter((b) => b.learnerId === memberId);
    const preferredCategories = new Set(memberBookings.map((b) => b.category));

    const candidates = state.offers
      .map((o) => getOfferViewModel(state, o, nowMs))
      .filter((vm) => vm.mentorId !== memberId && !vm.isFullyBooked);

    if (preferredCategories.size === 0) {
      return candidates.sort((a, b) => b.averageRating - a.averageRating).slice(0, 3);
    }

    const matched = candidates
      .filter((vm) => preferredCategories.has(vm.category))
      .sort((a, b) => b.averageRating - a.averageRating);

    return (matched.length > 0 ? matched : candidates.sort((a, b) => b.averageRating - a.averageRating)).slice(0, 3);
  }

  /**
   * Computes a leaderboard of mentors ranked by completed sessions, then avg rating.
   */
  function getTopMentors(state, nowMs = Date.now()) {
    return state.members
      .map((member) => {
        const mentorOffers = state.offers.filter((o) => o.mentorId === member.id);
        const completedCount = state.bookings.filter(
          (b) => b.mentorId === member.id && b.status === 'Completed'
        ).length;
        const earnedCredits = state.ledger
          .filter((l) => l.memberId === member.id && l.type === 'earning')
          .reduce((sum, l) => sum + l.amount, 0);

        let totalRatingWeighted = 0;
        let totalRatings = 0;
        mentorOffers.forEach((offer) => {
          const r = getOfferRating(state, offer);
          totalRatingWeighted += r.average * r.count;
          totalRatings += r.count;
        });
        const avgRating = totalRatings > 0 ? Number((totalRatingWeighted / totalRatings).toFixed(2)) : 0;

        return {
          ...member,
          offersCount: mentorOffers.length,
          completedCount,
          earnedCredits,
          avgRating,
          openSlotsCount: mentorOffers.reduce(
            (sum, o) => sum + getOpenFutureSlots(o, nowMs).length,
            0
          ),
        };
      })
      .sort((a, b) => b.completedCount - a.completedCount || b.avgRating - a.avgRating);
  }

  /**
   * Books a session enforcing all 5 required business rules atomically.
   */
  function bookSession(state, { learnerId, offerId, slotId, nowMs = Date.now() }) {
    const learner = getMemberById(state, learnerId);
    if (!learner) return fail('Learner account not found.', 'MEMBER_NOT_FOUND');

    const offer = state.offers.find((o) => o.id === offerId);
    if (!offer) return fail('Skill offer not found.', 'OFFER_NOT_FOUND');

    const mentor = getMemberById(state, offer.mentorId);
    const slot = offer.slots.find((s) => s.id === slotId);
    if (!slot) return fail('Selected time slot does not exist on this offer.', 'SLOT_NOT_FOUND');

    // Block 5: Learner tries to book their own offer
    if (offer.mentorId === learnerId) {
      return fail(
        `You cannot book your own skill offer ("${offer.title}"). Switch demo members to test booking this offer.`,
        'OWN_OFFER'
      );
    }

    // Block 2: Slot is already taken or in the past relative to current time
    if (slot.bookedByBookingId !== null) {
      return fail(
        'This time slot is already taken by another learner. Please choose an open slot.',
        'SLOT_TAKEN'
      );
    }
    if (slot.startMs <= nowMs) {
      return fail(
        'This time slot is in the past relative to the current time and cannot be booked.',
        'SLOT_IN_PAST'
      );
    }

    // Block 3: Learner already has 3 active (Booked) bookings
    const activeBookings = getActiveBookingsForLearner(state, learnerId);
    if (activeBookings.length >= Seed.MAX_ACTIVE_BOOKINGS) {
      return fail(
        `Booking limit reached: ${learner.name} already has ${activeBookings.length} active (Booked) sessions. Cancel or complete one before booking another.`,
        'MAX_ACTIVE_BOOKINGS'
      );
    }

    // Block 4: Learner already has another session overlapping the selected time slot
    const slotStartMs = slot.startMs;
    const slotEndMs = slot.startMs + offer.durationMinutes * MINUTE_MS;
    const overlapping = activeBookings.find(
      (b) => slotStartMs < b.endMs && b.startMs < slotEndMs
    );
    if (overlapping) {
      return fail(
        `Schedule conflict: this slot (${formatDateTime(slotStartMs)}) overlaps with your active booking "${overlapping.skillTitle}" (${formatDateTime(overlapping.startMs)}).`,
        'OVERLAPPING_SLOT'
      );
    }

    // Block 1: Learner does not have enough credits
    const balance = getMemberBalance(state, learnerId);
    if (balance < offer.creditCost) {
      return fail(
        `Insufficient credits: "${offer.title}" costs ${offer.creditCost} credit${offer.creditCost === 1 ? '' : 's'}, but ${learner.name} only has ${balance} credit${balance === 1 ? '' : 's'}.`,
        'INSUFFICIENT_CREDITS'
      );
    }

    // Commit atomic update
    const next = cloneState(state);
    const targetOffer = next.offers.find((o) => o.id === offerId);
    const targetSlot = targetOffer.slots.find((s) => s.id === slotId);

    const bookingId = `BK-${next.nextBookingSeq}`;
    next.nextBookingSeq += 1;

    const ledgerId = `LED-${next.nextLedgerSeq}`;
    next.nextLedgerSeq += 1;

    targetSlot.bookedByBookingId = bookingId;

    const booking = {
      id: bookingId,
      offerId: targetOffer.id,
      slotId: targetSlot.id,
      mentorId: targetOffer.mentorId,
      learnerId,
      skillTitle: targetOffer.title,
      category: targetOffer.category,
      durationMinutes: targetOffer.durationMinutes,
      creditCost: targetOffer.creditCost,
      startMs: slotStartMs,
      endMs: slotEndMs,
      status: 'Booked',
      createdAtMs: nowMs,
      completedAtMs: null,
      cancelledAtMs: null,
      refundAmount: null,
      rating: null,
      ratedAtMs: null,
    };

    next.bookings.push(booking);
    next.ledger.push({
      id: ledgerId,
      memberId: learnerId,
      timestampMs: nowMs,
      amount: -targetOffer.creditCost,
      type: 'booking',
      bookingId,
      offerId: targetOffer.id,
      offerTitle: targetOffer.title,
      note: `Booked session with ${mentor ? mentor.name : 'Mentor'}`,
    });

    saveState(next);
    return ok(
      next,
      { booking, newBalance: getMemberBalance(next, learnerId) },
      `Confirmed! Booking ${bookingId} created for "${targetOffer.title}" (-${targetOffer.creditCost} credits).`
    );
  }

  /**
   * Computes the 2-hour cancellation refund preview for UI clarity.
   */
  function computeRefundPreview(booking, nowMs = Date.now()) {
    const msUntilStart = booking.startMs - nowMs;
    const isFullRefund = msUntilStart >= Seed.TWO_HOURS_MS;
    const refundAmount = isFullRefund
      ? booking.creditCost
      : Math.floor(booking.creditCost * 0.5);
    return {
      msUntilStart,
      isFullRefund,
      refundAmount,
      policyLabel: isFullRefund
        ? '100% full refund (>= 2 hours before start)'
        : '50% rounded-down refund (< 2 hours before start)',
    };
  }

  /**
   * Cancels a Booked session, applies the 2-hour refund rule, releases the slot,
   * and logs a `refund` ledger entry.
   */
  function cancelBooking(state, { bookingId, actorMemberId, nowMs = Date.now() }) {
    const existing = state.bookings.find((b) => b.id === bookingId);
    if (!existing) return fail('Booking not found.', 'BOOKING_NOT_FOUND');

    if (existing.learnerId !== actorMemberId) {
      return fail('Only the learner who booked this session can cancel it.', 'UNAUTHORIZED');
    }

    if (existing.status !== 'Booked') {
      return fail(
        `Cannot cancel booking ${bookingId} because its status is already "${existing.status}". Only "Booked" sessions can be cancelled.`,
        'INVALID_STATUS'
      );
    }

    const preview = computeRefundPreview(existing, nowMs);
    const next = cloneState(state);
    const booking = next.bookings.find((b) => b.id === bookingId);

    booking.status = 'Cancelled';
    booking.cancelledAtMs = nowMs;
    booking.refundAmount = preview.refundAmount;

    // Release slot so other learners can book it again (if still in the future)
    const offer = next.offers.find((o) => o.id === booking.offerId);
    if (offer) {
      const slot = offer.slots.find((s) => s.id === booking.slotId);
      if (slot && slot.bookedByBookingId === booking.id) {
        slot.bookedByBookingId = null;
      }
    }

    const ledgerId = `LED-${next.nextLedgerSeq}`;
    next.nextLedgerSeq += 1;

    next.ledger.push({
      id: ledgerId,
      memberId: booking.learnerId,
      timestampMs: nowMs,
      amount: preview.refundAmount,
      type: 'refund',
      bookingId: booking.id,
      offerId: booking.offerId,
      offerTitle: booking.skillTitle,
      note: `Cancelled (${preview.policyLabel})`,
    });

    saveState(next);
    return ok(
      next,
      { booking, refundAmount: preview.refundAmount, isFullRefund: preview.isFullRefund },
      `Booking ${booking.id} cancelled. Refunded ${preview.refundAmount} credit${preview.refundAmount === 1 ? '' : 's'} (${preview.policyLabel}).`
    );
  }

  /**
   * Marks a Booked session as Completed (Mentor only, and ONLY after startMs).
   * Transfers creditCost to mentor's wallet via an `earning` ledger entry.
   */
  function completeBooking(state, { bookingId, actorMemberId, nowMs = Date.now() }) {
    const existing = state.bookings.find((b) => b.id === bookingId);
    if (!existing) return fail('Booking not found.', 'BOOKING_NOT_FOUND');

    if (existing.mentorId !== actorMemberId) {
      return fail('Only the mentor for this offer can mark the session completed.', 'UNAUTHORIZED');
    }

    if (existing.status !== 'Booked') {
      return fail(
        `Cannot mark booking ${bookingId} completed because its status is "${existing.status}".`,
        'INVALID_STATUS'
      );
    }

    if (nowMs < existing.startMs) {
      return fail(
        `Cannot mark "${existing.skillTitle}" completed yet — scheduled start time (${formatDateTime(existing.startMs)}) has not arrived.`,
        'SESSION_NOT_STARTED'
      );
    }

    const next = cloneState(state);
    const booking = next.bookings.find((b) => b.id === bookingId);
    const learner = getMemberById(next, booking.learnerId);

    booking.status = 'Completed';
    booking.completedAtMs = nowMs;

    const ledgerId = `LED-${next.nextLedgerSeq}`;
    next.nextLedgerSeq += 1;

    next.ledger.push({
      id: ledgerId,
      memberId: booking.mentorId,
      timestampMs: nowMs,
      amount: booking.creditCost,
      type: 'earning',
      bookingId: booking.id,
      offerId: booking.offerId,
      offerTitle: booking.skillTitle,
      note: `Completed mentoring session for ${learner ? learner.name : 'Learner'}`,
    });

    saveState(next);
    return ok(
      next,
      { booking, earnedCredits: booking.creditCost },
      `Session ${booking.id} marked Completed! +${booking.creditCost} credit${booking.creditCost === 1 ? '' : 's'} added to your wallet.`
    );
  }

  /**
   * Submits a 1–5 star rating ONCE on a Completed session and updates offer rating.
   */
  function rateBooking(state, { bookingId, actorMemberId, rating, nowMs = Date.now() }) {
    const existing = state.bookings.find((b) => b.id === bookingId);
    if (!existing) return fail('Booking not found.', 'BOOKING_NOT_FOUND');

    if (existing.learnerId !== actorMemberId) {
      return fail('Only the learner of this session can rate it.', 'UNAUTHORIZED');
    }

    if (existing.status !== 'Completed') {
      return fail(
        `You can only rate Completed sessions. This session is currently "${existing.status}".`,
        'NOT_COMPLETED'
      );
    }

    if (existing.rating !== null && existing.rating !== undefined) {
      return fail(
        `You have already rated booking ${bookingId} (${existing.rating}/5). Ratings can only be submitted once.`,
        'ALREADY_RATED'
      );
    }

    const numericRating = Number(rating);
    if (!Number.isInteger(numericRating) || numericRating < 1 || numericRating > 5) {
      return fail('Rating must be a whole number between 1 and 5.', 'INVALID_RATING');
    }

    const next = cloneState(state);
    const booking = next.bookings.find((b) => b.id === bookingId);
    booking.rating = numericRating;
    booking.ratedAtMs = nowMs;

    const offer = next.offers.find((o) => o.id === booking.offerId);
    const updatedRating = offer ? getOfferRating(next, offer) : { average: numericRating, count: 1 };

    saveState(next);
    return ok(
      next,
      { booking, offerRating: updatedRating },
      `Thank you! Submitted ${numericRating}/5 rating for "${booking.skillTitle}" (new average: ${updatedRating.average.toFixed(1)}).`
    );
  }

  /**
   * Creates a new mentor skill offer with strict field, cost, and future-slot checks.
   */
  function createOffer(
    state,
    { mentorId, title, description = '', category, level, durationMinutes, creditCost, slotTimesMs, nowMs = Date.now() }
  ) {
    const mentor = getMemberById(state, mentorId);
    if (!mentor) return fail('Active mentor account not found.', 'MEMBER_NOT_FOUND');

    const cleanTitle = String(title || '').trim();
    if (!cleanTitle || cleanTitle.length < 3) {
      return fail('Please enter an offer title (at least 3 characters).', 'EMPTY_TITLE');
    }

    if (!Seed.CATEGORIES.includes(category)) {
      return fail('Please choose a valid skill category.', 'INVALID_CATEGORY');
    }

    if (!Seed.LEVELS.includes(level)) {
      return fail('Please choose Beginner, Intermediate, or Advanced level.', 'INVALID_LEVEL');
    }

    const cleanDuration = Number(durationMinutes);
    if (!Seed.DURATIONS.includes(cleanDuration)) {
      return fail('Duration must be either 30 or 60 minutes.', 'INVALID_DURATION');
    }

    const cleanCost = Number(creditCost);
    if (!Number.isInteger(cleanCost) || cleanCost < 1 || cleanCost > 5) {
      return fail('Credit cost must be a whole number between 1 and 5 credits.', 'INVALID_COST');
    }

    if (!Array.isArray(slotTimesMs) || slotTimesMs.length === 0) {
      return fail('Please add at least one valid future time slot before publishing your offer.', 'NO_SLOTS');
    }

    const uniqueTimes = [];
    const seen = new Set();
    for (const ts of slotTimesMs) {
      if (!Number.isFinite(ts) || ts <= nowMs) {
        return fail('All time slots must be valid dates/times strictly in the future.', 'PAST_SLOT');
      }
      if (!seen.has(ts)) {
        seen.add(ts);
        uniqueTimes.push(ts);
      }
    }

    uniqueTimes.sort((a, b) => a - b);

    const next = cloneState(state);
    const offerId = `off-${next.nextOfferSeq}`;
    next.nextOfferSeq += 1;

    const slots = uniqueTimes.map((startMs) => {
      const slotId = `slot-${next.nextSlotSeq}`;
      next.nextSlotSeq += 1;
      return { id: slotId, startMs, bookedByBookingId: null };
    });

    const newOffer = {
      id: offerId,
      mentorId,
      title: cleanTitle,
      description:
        String(description || '').trim() ||
        `Peer-led ${cleanDuration}-minute ${level.toLowerCase()} session on ${cleanTitle}.`,
      category,
      level,
      durationMinutes: cleanDuration,
      creditCost: cleanCost,
      seedRatingSum: 0,
      seedRatingCount: 0,
      createdAtMs: nowMs,
      slots,
    };

    next.offers.unshift(newOffer);
    saveState(next);

    return ok(
      next,
      { offer: newOffer },
      `Published "${cleanTitle}" (${cleanCost} cr, ${slots.length} future slot${slots.length === 1 ? '' : 's'}) to the Skill Marketplace!`
    );
  }

  /**
   * Adds an extra future slot to one of the mentor's existing offers.
   */
  function addSlotToOffer(state, { mentorId, offerId, startMs, nowMs = Date.now() }) {
    const offer = state.offers.find((o) => o.id === offerId);
    if (!offer) return fail('Offer not found.', 'OFFER_NOT_FOUND');
    if (offer.mentorId !== mentorId) return fail('You can only add slots to your own offers.', 'UNAUTHORIZED');
    if (!Number.isFinite(startMs) || startMs <= nowMs) {
      return fail('New time slot must be strictly in the future.', 'PAST_SLOT');
    }
    if (offer.slots.some((s) => s.startMs === startMs)) {
      return fail('This exact time slot already exists on the offer.', 'DUPLICATE_SLOT');
    }

    const next = cloneState(state);
    const target = next.offers.find((o) => o.id === offerId);
    const slotId = `slot-${next.nextSlotSeq}`;
    next.nextSlotSeq += 1;
    target.slots.push({ id: slotId, startMs, bookedByBookingId: null });
    target.slots.sort((a, b) => a.startMs - b.startMs);

    saveState(next);
    return ok(next, { slotId }, `Added new time slot (${formatDateTime(startMs)}) to "${target.title}".`);
  }

  function formatDateTime(ms) {
    const d = new Date(ms);
    return d.toLocaleString([], {
      weekday: 'short',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  }

  function formatRelativeTimeUntil(targetMs, nowMs = Date.now()) {
    const diff = targetMs - nowMs;
    const abs = Math.abs(diff);
    const mins = Math.round(abs / MINUTE_MS);
    if (mins < 60) {
      return diff >= 0 ? `in ${mins}m` : `${mins}m ago`;
    }
    const hrs = Math.floor(mins / 60);
    const remMins = mins % 60;
    if (hrs < 24) {
      const label = remMins > 0 ? `${hrs}h ${remMins}m` : `${hrs}h`;
      return diff >= 0 ? `in ${label}` : `${label} ago`;
    }
    const days = Math.floor(hrs / 24);
    const remHrs = hrs % 24;
    const label = remHrs > 0 ? `${days}d ${remHrs}h` : `${days}d`;
    return diff >= 0 ? `in ${label}` : `${label} ago`;
  }

  function exportLedgerCsv(state, memberId) {
    const entries = getMemberLedger(state, memberId);
    const header = ['Ledger ID', 'Date/Time', 'Type', 'Credits', 'Booking ID', 'Skill Offer', 'Note'];
    const escapeCell = (val) => `"${String(val ?? '').replace(/"/g, '""')}"`;
    const rows = entries.map((e) => [
      e.id,
      new Date(e.timestampMs).toISOString(),
      e.type,
      e.amount > 0 ? `+${e.amount}` : String(e.amount),
      e.bookingId,
      e.offerTitle,
      e.note,
    ]);
    return [header, ...rows].map((row) => row.map(escapeCell).join(',')).join('\n');
  }

  global.SkillSwapDomain = {
    loadState,
    saveState,
    resetState,
    setActiveMember,
    setRollNumber,
    getMemberById,
    getActiveMember,
    getMemberBalance,
    getMemberLedger,
    getActiveBookingsForLearner,
    getLearnerBookings,
    getMentorBookings,
    getOfferRating,
    getOpenFutureSlots,
    getOfferViewModel,
    filterAndSortOffers,
    getRecommendationsForMember,
    getTopMentors,
    bookSession,
    computeRefundPreview,
    cancelBooking,
    completeBooking,
    rateBooking,
    createOffer,
    addSlotToOffer,
    formatDateTime,
    formatRelativeTimeUntil,
    exportLedgerCsv,
  };
})(typeof window !== 'undefined' ? window : globalThis);
