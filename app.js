/**
 * SkillSwap — Presentation & Interaction Controller
 *
 * Reads and mutates application state exclusively through SkillSwapDomain,
 * keeping all 5 modules, the member switcher, and localStorage synchronized.
 */
(function (global) {
  'use strict';

  const Seed = global.SkillSwapSeed;
  const Domain = global.SkillSwapDomain;
  const VALID_THEMES = ['cobalt', 'emerald', 'obsidian', 'plum'];

  const ui = {
    state: null,
    currentView: 'marketplace',
    lastKnownBalance: null,
    filters: {
      search: '',
      category: 'All',
      level: 'All',
      sortBy: 'rating_desc',
    },
    selectedOfferId: null,
    selectedSlotId: null,
    lastBookingConfirmation: null,
    ledgerTypeFilter: 'All',
    sessionsStatusFilter: 'All',
    sessionsCalendarMode: false,
    pendingRatings: {},
    draftSlotsMs: [],
  };

  const els = {};

  function escapeHtml(value) {
    return String(value ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function showToast(message, type = 'success') {
    const toast = document.createElement('div');
    toast.className = `toast ${type}`;
    toast.textContent = message;
    els.toastRegion.appendChild(toast);
    setTimeout(() => {
      toast.remove();
    }, 4500);
  }

  function showInlineFeedback(message, type = 'error') {
    els.inlineFeedback.hidden = false;
    els.inlineFeedback.className = `inline-feedback ${type}`;
    els.inlineFeedback.innerHTML = `
      <span>${escapeHtml(message)}</span>
      <button type="button" class="btn btn-ghost btn-sm" aria-label="Dismiss message">Dismiss</button>
    `;
    const dismissBtn = els.inlineFeedback.querySelector('button');
    if (dismissBtn) {
      dismissBtn.addEventListener('click', clearInlineFeedback);
    }
  }

  function clearInlineFeedback() {
    els.inlineFeedback.hidden = true;
    els.inlineFeedback.innerHTML = '';
  }

  function toLocalDatetimeInputValue(ms) {
    const d = new Date(ms);
    const pad = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }

  function normalizeTheme(raw) {
    if (raw === 'light' || raw === 'paper') return 'cobalt';
    if (raw === 'sage') return 'emerald';
    if (raw === 'dark' || raw === 'midnight') return 'obsidian';
    if (raw === 'dusk') return 'plum';
    return VALID_THEMES.includes(raw) ? raw : 'cobalt';
  }

  function initTheme() {
    let saved = 'cobalt';
    try {
      saved = normalizeTheme(global.localStorage.getItem(Seed.THEME_STORAGE_KEY));
    } catch (_err) {
      saved = 'cobalt';
    }
    applyTheme(saved);
  }

  function applyTheme(theme) {
    const resolved = normalizeTheme(theme);
    document.documentElement.setAttribute('data-theme', resolved);
    if (els.themeSelect) {
      els.themeSelect.value = resolved;
    }
    try {
      global.localStorage.setItem(Seed.THEME_STORAGE_KEY, resolved);
    } catch (_err) {
      // Ignore storage errors
    }
  }

  function setSidebarOpen(isOpen) {
    if (!els.sidebarAside || !els.sidebarBackdrop || !els.mobileMenuBtn) return;
    els.sidebarAside.classList.toggle('open', isOpen);
    els.sidebarBackdrop.hidden = !isOpen;
    els.mobileMenuBtn.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
  }

  function switchView(viewName) {
    ui.currentView = viewName;
    clearInlineFeedback();
    setSidebarOpen(false);

    document.querySelectorAll('.nav-tab').forEach((tab) => {
      tab.classList.toggle('active', tab.dataset.view === viewName);
    });
    document.querySelectorAll('.module-view').forEach((section) => {
      const isTarget = section.id === `view-${viewName}`;
      section.hidden = !isTarget;
      section.classList.toggle('active', isTarget);
    });

    renderAll();
  }

  function renderRollNumber() {
    const roll = ui.state.rollNumber || Seed.ROLL_NUMBER;
    els.headerRollNumber.textContent = roll;
    els.heroRollNumber.textContent = roll;
  }

  function renderMemberSwitcher() {
    const currentId = ui.state.activeMemberId;
    els.memberSwitcher.innerHTML = ui.state.members
      .map((m) => {
        const bal = Domain.getMemberBalance(ui.state, m.id);
        return `<option value="${escapeHtml(m.id)}" ${m.id === currentId ? 'selected' : ''}>${escapeHtml(m.name)} (${bal} cr)</option>`;
      })
      .join('');
  }

  function renderNavBadges() {
    const member = Domain.getActiveMember(ui.state);
    const bal = Domain.getMemberBalance(ui.state, member.id);
    const activeBookings = Domain.getActiveBookingsForLearner(ui.state, member.id);
    const mentorReadyCount = Domain.getMentorBookings(ui.state, member.id).filter(
      (b) => b.status === 'Booked' && Date.now() >= b.startMs
    ).length;

    els.navBalanceBadge.textContent = `${bal} cr`;
    if (ui.lastKnownBalance !== null && ui.lastKnownBalance !== bal) {
      els.navBalanceBadge.classList.remove('pop');
      void els.navBalanceBadge.offsetWidth;
      els.navBalanceBadge.classList.add('pop');
    }
    ui.lastKnownBalance = bal;

    els.navSessionsBadge.textContent = `${activeBookings.length}/${Seed.MAX_ACTIVE_BOOKINGS}`;
    els.navMentorBadge.hidden = mentorReadyCount === 0;
    els.navMentorBadge.textContent = `${mentorReadyCount} due`;
  }

  function renderHeroMemberCard() {
    const member = Domain.getActiveMember(ui.state);
    const bal = Domain.getMemberBalance(ui.state, member.id);
    const activeCount = Domain.getActiveBookingsForLearner(ui.state, member.id).length;
    const mentoredCompleted = Domain.getMentorBookings(ui.state, member.id).filter(
      (b) => b.status === 'Completed'
    ).length;

    els.heroMemberCard.innerHTML = `
      <div class="member-header">
        <div class="avatar-circle" style="background:${escapeHtml(member.accentColor)}">${escapeHtml(member.initials)}</div>
        <div>
          <div class="member-meta-title">${escapeHtml(member.name)}</div>
          <div class="member-meta-sub">${escapeHtml(member.department)}</div>
        </div>
      </div>
      <p class="muted-text" style="margin:0">${escapeHtml(member.bio)}</p>
      <div class="hero-stats-row">
        <div class="mini-stat">
          <span class="mini-stat-value">${bal}</span>
          <span class="mini-stat-label">Credits</span>
        </div>
        <div class="mini-stat">
          <span class="mini-stat-value">${activeCount}/${Seed.MAX_ACTIVE_BOOKINGS}</span>
          <span class="mini-stat-label">Booked</span>
        </div>
        <div class="mini-stat">
          <span class="mini-stat-value">${mentoredCompleted}</span>
          <span class="mini-stat-label">Taught</span>
        </div>
      </div>
    `;
  }

  function renderRecommendations() {
    const isFiltered =
      ui.filters.search.trim() !== '' ||
      ui.filters.category !== 'All' ||
      ui.filters.level !== 'All';

    if (isFiltered) {
      els.recommendationsStrip.innerHTML = '';
      return;
    }

    const member = Domain.getActiveMember(ui.state);
    const recs = Domain.getRecommendationsForMember(ui.state, member.id, Date.now());
    if (recs.length === 0) {
      els.recommendationsStrip.innerHTML = '';
      return;
    }

    els.recommendationsStrip.innerHTML = `
      <div class="rec-box">
        <div class="rec-title">Recommended for ${escapeHtml(member.name)}</div>
        <div class="rec-pills">
          ${recs
            .map(
              (r) => `
              <button type="button" class="rec-pill-btn" data-book-offer="${escapeHtml(r.id)}">
                <span>${escapeHtml(r.title)}</span>
                <span class="badge badge-category">${escapeHtml(r.category)}</span>
                <span class="muted-text">${r.creditCost} cr • ★ ${r.averageRating.toFixed(1)}</span>
              </button>
            `
            )
            .join('')}
        </div>
      </div>
    `;

    els.recommendationsStrip.querySelectorAll('[data-book-offer]').forEach((btn) => {
      btn.addEventListener('click', () => {
        openOfferInBooking(btn.dataset.bookOffer);
      });
    });
  }

  function renderMarketplace() {
    const member = Domain.getActiveMember(ui.state);
    const nowMs = Date.now();
    const offers = Domain.filterAndSortOffers(ui.state, {
      ...ui.filters,
      nowMs,
    });

    els.marketplaceCount.textContent = `Showing ${offers.length} of ${ui.state.offers.length} offers`;
    renderRecommendations();

    if (offers.length === 0) {
      els.marketplaceGrid.innerHTML = `
        <div class="empty-state" style="grid-column: 1 / -1;">
          <h3>No matching skill offers found</h3>
          <p>Try clearing your search query or adjusting the category and level filters.</p>
          <button type="button" class="btn btn-secondary btn-sm" id="empty-clear-filters">Reset Filters</button>
        </div>
      `;
      const btn = document.getElementById('empty-clear-filters');
      if (btn) btn.addEventListener('click', clearMarketplaceFilters);
      return;
    }

    els.marketplaceGrid.innerHTML = offers
      .map((offer, idx) => {
        const isOwn = offer.mentorId === member.id;
        const slotBadge = offer.isFullyBooked
          ? `<span class="badge badge-full">Fully Booked</span>`
          : `<span class="badge badge-open">${offer.openSlotsCount} open slot${offer.openSlotsCount === 1 ? '' : 's'}</span>`;

        const ownBadge = isOwn ? `<span class="badge badge-own">Your Offer</span>` : '';

        const ratingText =
          offer.ratingCount > 0
            ? `★ ${offer.averageRating.toFixed(1)} (${offer.ratingCount})`
            : 'New Offer';

        let actionHtml = '';
        if (isOwn) {
          actionHtml = `<button type="button" class="btn btn-secondary btn-sm" disabled title="You cannot book your own offer">Your Offer</button>`;
        } else if (offer.isFullyBooked) {
          actionHtml = `<button type="button" class="btn btn-secondary btn-sm" disabled title="No open future slots remain">Fully Booked</button>`;
        } else {
          actionHtml = `<button type="button" class="btn btn-primary btn-sm" data-book-offer="${escapeHtml(offer.id)}">Select Slot</button>`;
        }

        return `
          <article class="card offer-card" style="--stagger:${Math.min(idx, 10)}">
            <div>
              <div class="offer-badges">
                <span class="badge badge-category">${escapeHtml(offer.category)}</span>
                <span class="badge badge-level">${escapeHtml(offer.level)}</span>
                <span class="badge badge-duration">${offer.durationMinutes} min</span>
                ${slotBadge}
                ${ownBadge}
              </div>
              <h3 class="offer-title">${escapeHtml(offer.title)}</h3>
              <p class="offer-desc">${escapeHtml(offer.description)}</p>
            </div>

            <div>
              <div class="offer-mentor-row">
                <div class="mentor-inline">
                  <span class="avatar-circle avatar-sm" style="background:${escapeHtml(offer.mentorAccent)}">${escapeHtml(offer.mentorInitials)}</span>
                  <span>${escapeHtml(offer.mentorName)}</span>
                </div>
                <span class="offer-rating">${escapeHtml(ratingText)}</span>
              </div>

              <div class="offer-footer">
                <span class="credit-price">${offer.creditCost} credit${offer.creditCost === 1 ? '' : 's'}</span>
                ${actionHtml}
              </div>
            </div>
          </article>
        `;
      })
      .join('');

    els.marketplaceGrid.querySelectorAll('[data-book-offer]').forEach((btn) => {
      btn.addEventListener('click', () => {
        openOfferInBooking(btn.dataset.bookOffer);
      });
    });
  }

  function openOfferInBooking(offerId) {
    ui.selectedOfferId = offerId;
    ui.selectedSlotId = null;
    ui.lastBookingConfirmation = null;
    switchView('booking');
  }

  function renderBookingModule() {
    const nowMs = Date.now();
    const member = Domain.getActiveMember(ui.state);
    const balance = Domain.getMemberBalance(ui.state, member.id);
    const activeBookings = Domain.getActiveBookingsForLearner(ui.state, member.id);

    const allVms = ui.state.offers.map((o) => Domain.getOfferViewModel(ui.state, o, nowMs));
    if (!ui.selectedOfferId || !allVms.some((o) => o.id === ui.selectedOfferId)) {
      const firstOpen = allVms.find((o) => !o.isFullyBooked && o.mentorId !== member.id) || allVms[0];
      ui.selectedOfferId = firstOpen ? firstOpen.id : null;
    }

    els.bookingOfferSelect.innerHTML = allVms
      .map((vm) => {
        const tag = vm.mentorId === member.id
          ? 'Your Offer'
          : vm.isFullyBooked
            ? 'Fully Booked'
            : `${vm.openSlotsCount} open`;
        return `<option value="${escapeHtml(vm.id)}" ${vm.id === ui.selectedOfferId ? 'selected' : ''}>${escapeHtml(vm.title)} — ${escapeHtml(vm.mentorName)} (${vm.creditCost} cr • ${tag})</option>`;
      })
      .join('');

    els.bookingGuardSummary.innerHTML = `
      <span class="badge ${balance > 0 ? 'badge-open' : 'badge-full'}">Balance: ${balance} cr</span>
      <span class="badge ${activeBookings.length >= Seed.MAX_ACTIVE_BOOKINGS ? 'badge-full' : 'badge-category'}">Active: ${activeBookings.length}/${Seed.MAX_ACTIVE_BOOKINGS}</span>
    `;

    const selectedVm = allVms.find((o) => o.id === ui.selectedOfferId);
    if (!selectedVm) {
      els.bookingOfferDetails.innerHTML = '<p class="muted-text">No offers available.</p>';
      els.bookingSlotsList.innerHTML = '';
      els.confirmBookingBtn.disabled = true;
      return;
    }

    const isOwn = selectedVm.mentorId === member.id;
    els.bookingOfferDetails.innerHTML = `
      <div class="offer-badges">
        <span class="badge badge-category">${escapeHtml(selectedVm.category)}</span>
        <span class="badge badge-level">${escapeHtml(selectedVm.level)}</span>
        <span class="badge badge-duration">${selectedVm.durationMinutes} min</span>
        ${isOwn ? '<span class="badge badge-own">Your Own Offer</span>' : ''}
        ${selectedVm.isFullyBooked ? '<span class="badge badge-full">Fully Booked</span>' : `<span class="badge badge-open">${selectedVm.openSlotsCount} open</span>`}
      </div>
      <h3 style="margin-bottom:6px">${escapeHtml(selectedVm.title)}</h3>
      <p class="offer-desc">${escapeHtml(selectedVm.description)}</p>
      <div class="session-meta-grid">
        <span><strong>Mentor:</strong> ${escapeHtml(selectedVm.mentorName)}</span>
        <span><strong>Cost:</strong> ${selectedVm.creditCost} credit${selectedVm.creditCost === 1 ? '' : 's'}</span>
        <span><strong>Rating:</strong> ${selectedVm.ratingCount > 0 ? `★ ${selectedVm.averageRating.toFixed(1)} (${selectedVm.ratingCount})` : 'New'}</span>
      </div>
      ${isOwn ? '<div class="info-banner" style="margin-top:12px;margin-bottom:0">Members cannot book their own offers. Confirming will show the blocked rule message.</div>' : ''}
      ${!isOwn && selectedVm.isFullyBooked ? '<div class="info-banner" style="margin-top:12px;margin-bottom:0">This offer is currently Fully Booked (0 open future slots).</div>' : ''}
    `;

    if (selectedVm.sortedSlots.length === 0) {
      els.bookingSlotsList.innerHTML = `
        <div class="empty-state">
          <h3>No time slots scheduled</h3>
          <p>This offer currently has no scheduled slots.</p>
        </div>
      `;
      els.confirmBookingBtn.disabled = true;
    } else {
      els.bookingSlotsList.innerHTML = selectedVm.sortedSlots
        .map((slot) => {
          const isTaken = slot.bookedByBookingId !== null;
          const isPast = slot.startMs <= nowMs;
          const endMs = slot.startMs + selectedVm.durationMinutes * 60 * 1000;
          const hasOverlap = activeBookings.some(
            (b) => slot.startMs < b.endMs && b.startMs < endMs
          );
          const isSelected = ui.selectedSlotId === slot.id;

          let statusBadge = '<span class="badge badge-open">Open</span>';
          if (isTaken) {
            statusBadge = '<span class="badge badge-full">Taken</span>';
          } else if (isPast) {
            statusBadge = '<span class="badge badge-level">Past</span>';
          } else if (hasOverlap && !isOwn) {
            statusBadge = '<span class="badge badge-own">Overlaps Schedule</span>';
          }

          return `
            <button
              type="button"
              class="slot-option ${isSelected ? 'selected' : ''} ${isTaken || isPast ? 'slot-blocked' : ''}"
              data-slot-id="${escapeHtml(slot.id)}"
            >
              <div>
                <div class="slot-time-main">${escapeHtml(Domain.formatDateTime(slot.startMs))}</div>
                <div class="slot-time-sub">
                  ${selectedVm.durationMinutes} min • ${escapeHtml(Domain.formatRelativeTimeUntil(slot.startMs, nowMs))}
                </div>
              </div>
              <div>${statusBadge}</div>
            </button>
          `;
        })
        .join('');

      els.bookingSlotsList.querySelectorAll('[data-slot-id]').forEach((btn) => {
        btn.addEventListener('click', () => {
          ui.selectedSlotId = btn.dataset.slotId;
          ui.lastBookingConfirmation = null;
          renderBookingModule();
        });
      });
    }

    const chosenSlot = selectedVm.sortedSlots.find((s) => s.id === ui.selectedSlotId);
    if (chosenSlot) {
      els.bookingSelectionPreview.innerHTML = `Selected: <strong>${escapeHtml(Domain.formatDateTime(chosenSlot.startMs))}</strong> (${selectedVm.creditCost} cr)`;
      els.confirmBookingBtn.disabled = false;
    } else {
      els.bookingSelectionPreview.textContent = 'Select a slot above to book.';
      els.confirmBookingBtn.disabled = true;
    }

    if (ui.lastBookingConfirmation) {
      const c = ui.lastBookingConfirmation;
      els.bookingConfirmationCard.hidden = false;
      els.bookingConfirmationCard.innerHTML = `
        <strong>Booking Confirmed — ${escapeHtml(c.booking.id)}</strong>
        <p style="margin:6px 0 10px">
          Reserved <strong>${escapeHtml(c.booking.skillTitle)}</strong> for
          <strong>${escapeHtml(Domain.formatDateTime(c.booking.startMs))}</strong>.
          Deducted <strong>${c.booking.creditCost} credits</strong> (New balance: <strong>${c.newBalance} credits</strong>).
        </p>
        <div class="hero-actions">
          <button type="button" class="btn btn-success btn-sm" id="conf-go-sessions">View in My Sessions</button>
          <button type="button" class="btn btn-secondary btn-sm" id="conf-go-wallet">Check Credit Wallet</button>
        </div>
      `;
      document.getElementById('conf-go-sessions')?.addEventListener('click', () => switchView('sessions'));
      document.getElementById('conf-go-wallet')?.addEventListener('click', () => switchView('wallet'));
    } else {
      els.bookingConfirmationCard.hidden = true;
      els.bookingConfirmationCard.innerHTML = '';
    }
  }

  function handleConfirmBooking() {
    clearInlineFeedback();
    const member = Domain.getActiveMember(ui.state);
    const result = Domain.bookSession(ui.state, {
      learnerId: member.id,
      offerId: ui.selectedOfferId,
      slotId: ui.selectedSlotId,
      nowMs: Date.now(),
    });

    if (!result.ok) {
      showInlineFeedback(result.error, 'error');
      showToast(result.error, 'error');
      return;
    }

    ui.state = result.state;
    ui.selectedSlotId = null;
    ui.lastBookingConfirmation = result.data;
    showInlineFeedback(result.message, 'success');
    showToast(result.message, 'success');
    renderAll();
  }

  function renderWallet() {
    const member = Domain.getActiveMember(ui.state);
    const balance = Domain.getMemberBalance(ui.state, member.id);
    const fullLedger = Domain.getMemberLedger(ui.state, member.id);

    const earned = fullLedger
      .filter((e) => e.type === 'earning')
      .reduce((s, e) => s + e.amount, 0);
    const spent = fullLedger
      .filter((e) => e.type === 'booking')
      .reduce((s, e) => s + Math.abs(e.amount), 0);
    const refunded = fullLedger
      .filter((e) => e.type === 'refund')
      .reduce((s, e) => s + e.amount, 0);
    const ledgerNet = fullLedger.reduce((s, e) => s + e.amount, 0);

    els.walletSummaryCards.innerHTML = `
      <div class="card stat-card" style="--stagger:0">
        <div class="stat-label">Current Balance</div>
        <div class="stat-value">${balance} cr</div>
        <div class="stat-note">10 starting ${ledgerNet >= 0 ? '+' : '-'} ${Math.abs(ledgerNet)} net = ${balance}</div>
      </div>
      <div class="card stat-card" style="--stagger:1">
        <div class="stat-label">Earned Mentoring</div>
        <div class="stat-value delta-pos">+${earned}</div>
        <div class="stat-note">From completed sessions</div>
      </div>
      <div class="card stat-card" style="--stagger:2">
        <div class="stat-label">Spent Booking</div>
        <div class="stat-value delta-neg">-${spent}</div>
        <div class="stat-note">Across learner bookings</div>
      </div>
      <div class="card stat-card" style="--stagger:3">
        <div class="stat-label">Refunds Received</div>
        <div class="stat-value">+${refunded}</div>
        <div class="stat-note">2-hour cancellation rule</div>
      </div>
    `;

    const filteredLedger =
      ui.ledgerTypeFilter === 'All'
        ? fullLedger
        : fullLedger.filter((e) => e.type === ui.ledgerTypeFilter);

    if (filteredLedger.length === 0) {
      els.walletLedgerContainer.innerHTML = `
        <div class="empty-state">
          <h3>No ${ui.ledgerTypeFilter === 'All' ? '' : `${escapeHtml(ui.ledgerTypeFilter)} `}ledger entries yet</h3>
          <p>${escapeHtml(member.name)} starts with ${Seed.STARTING_CREDITS} credits. Book or complete a session to see entries.</p>
        </div>
      `;
      return;
    }

    els.walletLedgerContainer.innerHTML = `
      <div class="table-wrap">
        <table class="data-table">
          <thead>
            <tr>
              <th>Date &amp; Time</th>
              <th>Type</th>
              <th>Credits</th>
              <th>Booking Ref</th>
              <th>Session &amp; Note</th>
            </tr>
          </thead>
          <tbody>
            ${filteredLedger
              .map((entry) => {
                const badgeClass =
                  entry.type === 'earning'
                    ? 'badge-open'
                    : entry.type === 'refund'
                      ? 'badge-category'
                      : 'badge-own';
                const deltaClass = entry.amount >= 0 ? 'delta-pos' : 'delta-neg';
                const deltaText = entry.amount > 0 ? `+${entry.amount} cr` : `${entry.amount} cr`;

                return `
                  <tr>
                    <td>${escapeHtml(Domain.formatDateTime(entry.timestampMs))}</td>
                    <td><span class="badge ${badgeClass}">${escapeHtml(entry.type)}</span></td>
                    <td class="${deltaClass}">${escapeHtml(deltaText)}</td>
                    <td><code>${escapeHtml(entry.bookingId)}</code></td>
                    <td>
                      <strong>${escapeHtml(entry.offerTitle)}</strong>
                      <div class="muted-text">${escapeHtml(entry.note)}</div>
                    </td>
                  </tr>
                `;
              })
              .join('')}
          </tbody>
        </table>
      </div>
    `;
  }

  function renderSessions() {
    const nowMs = Date.now();
    const member = Domain.getActiveMember(ui.state);
    const allLearnerBookings = Domain.getLearnerBookings(ui.state, member.id);

    document.querySelectorAll('#sessions-status-tabs .pill-tab').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.status === ui.sessionsStatusFilter);
    });
    els.toggleCalendarViewBtn.textContent = ui.sessionsCalendarMode ? 'List View' : 'Calendar View';

    const filtered =
      ui.sessionsStatusFilter === 'All'
        ? allLearnerBookings
        : allLearnerBookings.filter((b) => b.status === ui.sessionsStatusFilter);

    if (filtered.length === 0) {
      els.sessionsListContainer.innerHTML = `
        <div class="empty-state">
          <h3>No ${ui.sessionsStatusFilter === 'All' ? '' : `${escapeHtml(ui.sessionsStatusFilter)} `}sessions found</h3>
          <p>Explore the Skill Marketplace to book a peer learning session.</p>
          <button type="button" class="btn btn-primary btn-sm" id="empty-sessions-browse">Explore Marketplace</button>
        </div>
      `;
      document.getElementById('empty-sessions-browse')?.addEventListener('click', () => switchView('marketplace'));
      return;
    }

    if (ui.sessionsCalendarMode) {
      const grouped = new Map();
      filtered.forEach((b) => {
        const dayKey = new Date(b.startMs).toLocaleDateString([], {
          weekday: 'short',
          month: 'short',
          day: 'numeric',
        });
        if (!grouped.has(dayKey)) grouped.set(dayKey, []);
        grouped.get(dayKey).push(b);
      });

      els.sessionsListContainer.innerHTML = `
        <div class="calendar-grid">
          ${Array.from(grouped.entries())
            .map(
              ([dayLabel, items]) => `
              <div class="card calendar-day-card">
                <h4>${escapeHtml(dayLabel)}</h4>
                ${items
                  .map((b) => {
                    const mentor = Domain.getMemberById(ui.state, b.mentorId);
                    return `
                      <div class="calendar-item">
                        <div><strong>${escapeHtml(b.skillTitle)}</strong></div>
                        <div class="muted-text">
                          ${new Date(b.startMs).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} •
                          ${escapeHtml(mentor ? mentor.name : 'Mentor')} •
                          <span class="badge ${statusBadgeClass(b.status)}">${escapeHtml(b.status)}</span>
                        </div>
                      </div>
                    `;
                  })
                  .join('')}
              </div>
            `
            )
            .join('')}
        </div>
      `;
      return;
    }

    els.sessionsListContainer.innerHTML = `
      <div class="sessions-list">
        ${filtered
          .map((booking, idx) => {
            const mentor = Domain.getMemberById(ui.state, booking.mentorId);
            const refundInfo =
              booking.status === 'Booked' ? Domain.computeRefundPreview(booking, nowMs) : null;
            const selectedStar = ui.pendingRatings[booking.id] || 5;

            let actionsHtml = '';
            if (booking.status === 'Booked') {
              actionsHtml = `
                <div class="muted-text">
                  Cancel now: <strong>${refundInfo.refundAmount} cr</strong> (${escapeHtml(refundInfo.policyLabel)})
                </div>
                <button type="button" class="btn btn-outline-danger btn-sm" data-cancel-booking="${escapeHtml(booking.id)}">
                  Cancel Session
                </button>
              `;
            } else if (booking.status === 'Completed' && booking.rating === null) {
              actionsHtml = `
                <div class="rating-controls">
                  <span class="muted-text">Rate session (1–5):</span>
                  <div class="star-picker" role="group" aria-label="Select rating for ${escapeHtml(booking.skillTitle)}">
                    ${[1, 2, 3, 4, 5]
                      .map(
                        (star) => `
                        <button
                          type="button"
                          class="star-btn ${selectedStar === star ? 'active' : ''}"
                          data-pick-star="${star}"
                          data-booking-id="${escapeHtml(booking.id)}"
                        >${star} ★</button>
                      `
                      )
                      .join('')}
                  </div>
                  <button type="button" class="btn btn-primary btn-sm" data-submit-rating="${escapeHtml(booking.id)}">
                    Submit Rating
                  </button>
                </div>
              `;
            } else if (booking.status === 'Completed' && booking.rating !== null) {
              actionsHtml = `
                <div class="badge badge-open">Rated ${booking.rating}/5 ★</div>
                <span class="muted-text">Ratings can only be submitted once.</span>
              `;
            } else if (booking.status === 'Cancelled') {
              actionsHtml = `
                <span class="muted-text">
                  Cancelled ${escapeHtml(Domain.formatDateTime(booking.cancelledAtMs))} •
                  Refunded <strong>${booking.refundAmount ?? 0} cr</strong>
                </span>
              `;
            }

            return `
              <article class="card session-card" style="--stagger:${Math.min(idx, 8)}">
                <div class="session-card-top">
                  <div>
                    <div class="offer-badges" style="margin-bottom:6px">
                      <span class="badge ${statusBadgeClass(booking.status)}">${escapeHtml(booking.status)}</span>
                      <span class="badge badge-category">${escapeHtml(booking.category)}</span>
                      <span class="badge badge-level">${escapeHtml(booking.id)}</span>
                    </div>
                    <h3 style="margin-bottom:4px">${escapeHtml(booking.skillTitle)}</h3>
                  </div>
                  <div class="credit-price">${booking.creditCost} credit${booking.creditCost === 1 ? '' : 's'}</div>
                </div>

                <div class="session-meta-grid">
                  <span><strong>Mentor:</strong> ${escapeHtml(mentor ? mentor.name : 'Unknown')}</span>
                  <span><strong>Scheduled:</strong> ${escapeHtml(Domain.formatDateTime(booking.startMs))} (${booking.durationMinutes} min • ${escapeHtml(Domain.formatRelativeTimeUntil(booking.startMs, nowMs))})</span>
                </div>

                <div class="session-actions-row">
                  ${actionsHtml}
                </div>
              </article>
            `;
          })
          .join('')}
      </div>
    `;

    els.sessionsListContainer.querySelectorAll('[data-cancel-booking]').forEach((btn) => {
      btn.addEventListener('click', () => handleCancelBooking(btn.dataset.cancelBooking));
    });

    els.sessionsListContainer.querySelectorAll('[data-pick-star]').forEach((btn) => {
      btn.addEventListener('click', () => {
        ui.pendingRatings[btn.dataset.bookingId] = Number(btn.dataset.pickStar);
        renderSessions();
      });
    });

    els.sessionsListContainer.querySelectorAll('[data-submit-rating]').forEach((btn) => {
      btn.addEventListener('click', () => handleSubmitRating(btn.dataset.submitRating));
    });
  }

  function statusBadgeClass(status) {
    if (status === 'Booked') return 'badge-category';
    if (status === 'Completed') return 'badge-open';
    return 'badge-full';
  }

  function handleCancelBooking(bookingId) {
    clearInlineFeedback();
    const member = Domain.getActiveMember(ui.state);
    const result = Domain.cancelBooking(ui.state, {
      bookingId,
      actorMemberId: member.id,
      nowMs: Date.now(),
    });
    if (!result.ok) {
      showInlineFeedback(result.error, 'error');
      showToast(result.error, 'error');
      return;
    }
    ui.state = result.state;
    showInlineFeedback(result.message, 'success');
    showToast(result.message, 'success');
    renderAll();
  }

  function handleSubmitRating(bookingId) {
    clearInlineFeedback();
    const member = Domain.getActiveMember(ui.state);
    const rating = ui.pendingRatings[bookingId] || 5;
    const result = Domain.rateBooking(ui.state, {
      bookingId,
      actorMemberId: member.id,
      rating,
      nowMs: Date.now(),
    });
    if (!result.ok) {
      showInlineFeedback(result.error, 'error');
      showToast(result.error, 'error');
      return;
    }
    ui.state = result.state;
    delete ui.pendingRatings[bookingId];
    showInlineFeedback(result.message, 'success');
    showToast(result.message, 'success');
    renderAll();
  }

  function renderDraftSlots() {
    if (ui.draftSlotsMs.length === 0) {
      els.draftSlotsList.innerHTML = `<li class="muted-text">No slots added yet. Add at least 1 future slot.</li>`;
      return;
    }

    els.draftSlotsList.innerHTML = ui.draftSlotsMs
      .slice()
      .sort((a, b) => a - b)
      .map(
        (ts, idx) => `
        <li class="draft-slot-item">
          <span>${escapeHtml(Domain.formatDateTime(ts))} <span class="muted-text">(${escapeHtml(Domain.formatRelativeTimeUntil(ts))})</span></span>
          <button type="button" class="btn btn-ghost btn-sm" data-remove-draft-slot="${idx}">Remove</button>
        </li>
      `
      )
      .join('');

    els.draftSlotsList.querySelectorAll('[data-remove-draft-slot]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const sorted = ui.draftSlotsMs.slice().sort((a, b) => a - b);
        sorted.splice(Number(btn.dataset.removeDraftSlot), 1);
        ui.draftSlotsMs = sorted;
        renderDraftSlots();
      });
    });
  }

  function renderMentorDesk() {
    const nowMs = Date.now();
    const member = Domain.getActiveMember(ui.state);
    const mentorBookings = Domain.getMentorBookings(ui.state, member.id);
    const mentorOffers = ui.state.offers
      .filter((o) => o.mentorId === member.id)
      .map((o) => Domain.getOfferViewModel(ui.state, o, nowMs));

    renderDraftSlots();

    if (mentorBookings.length === 0) {
      els.mentorBookingsContainer.innerHTML = `
        <div class="empty-state">
          <h3>No learner bookings yet</h3>
          <p>Bookings made on ${escapeHtml(member.name)}'s offers will appear here sorted by start time.</p>
        </div>
      `;
    } else {
      els.mentorBookingsContainer.innerHTML = `
        <div class="sessions-list">
          ${mentorBookings
            .map((booking, idx) => {
              const learner = Domain.getMemberById(ui.state, booking.learnerId);
              const hasStarted = nowMs >= booking.startMs;

              let actionArea = '';
              if (booking.status === 'Booked') {
                actionArea = `
                  <div class="muted-text">
                    ${hasStarted ? 'Started — ready to complete &amp; claim credits.' : `Starts ${escapeHtml(Domain.formatRelativeTimeUntil(booking.startMs, nowMs))} (cannot complete early).`}
                  </div>
                  <button
                    type="button"
                    class="btn ${hasStarted ? 'btn-success' : 'btn-secondary'} btn-sm"
                    data-complete-booking="${escapeHtml(booking.id)}"
                  >
                    Mark Completed (+${booking.creditCost} cr)
                  </button>
                `;
              } else if (booking.status === 'Completed') {
                actionArea = `
                  <span class="badge badge-open">Completed (+${booking.creditCost} cr)</span>
                  <span class="muted-text">${booking.rating ? `Rated ${booking.rating}/5 ★` : 'Awaiting learner rating'}</span>
                `;
              } else {
                actionArea = `<span class="badge badge-full">Cancelled by Learner</span>`;
              }

              return `
                <div class="card" style="padding:14px;--stagger:${Math.min(idx, 8)}">
                  <div class="session-card-top">
                    <div>
                      <div class="offer-badges" style="margin-bottom:4px">
                        <span class="badge ${statusBadgeClass(booking.status)}">${escapeHtml(booking.status)}</span>
                        <span class="badge badge-level">${escapeHtml(booking.id)}</span>
                      </div>
                      <strong>${escapeHtml(booking.skillTitle)}</strong>
                      <div class="muted-text">
                        Learner: <strong>${escapeHtml(learner ? learner.name : 'Learner')}</strong> •
                        ${escapeHtml(Domain.formatDateTime(booking.startMs))} (${booking.durationMinutes} min)
                      </div>
                    </div>
                    <div class="credit-price">+${booking.creditCost} cr</div>
                  </div>
                  <div class="session-actions-row" style="margin-top:10px">
                    ${actionArea}
                  </div>
                </div>
              `;
            })
            .join('')}
        </div>
      `;

      els.mentorBookingsContainer.querySelectorAll('[data-complete-booking]').forEach((btn) => {
        btn.addEventListener('click', () => handleCompleteBooking(btn.dataset.completeBooking));
      });
    }

    if (mentorOffers.length === 0) {
      els.mentorOffersContainer.innerHTML = `
        <div class="empty-state">
          <h3>No published offers yet</h3>
          <p>Publish a skill offer on the left to start mentoring peers.</p>
        </div>
      `;
    } else {
      els.mentorOffersContainer.innerHTML = mentorOffers
        .map(
          (offer) => `
          <div class="mentor-offer-row">
            <div>
              <strong>${escapeHtml(offer.title)}</strong>
              <div class="muted-text">
                ${escapeHtml(offer.category)} • ${escapeHtml(offer.level)} • ${offer.durationMinutes}m •
                ${offer.creditCost} cr •
                ${offer.isFullyBooked ? 'Fully Booked (0 open)' : `${offer.openSlotsCount} open slot${offer.openSlotsCount === 1 ? '' : 's'}`}
              </div>
            </div>
            <button type="button" class="btn btn-secondary btn-sm" data-quick-add-slot="${escapeHtml(offer.id)}">
              + Add Future Slot
            </button>
          </div>
        `
        )
        .join('');

      els.mentorOffersContainer.querySelectorAll('[data-quick-add-slot]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const offerId = btn.dataset.quickAddSlot;
          const offer = ui.state.offers.find((o) => o.id === offerId);
          let candidateMs = Math.round((Date.now() + 24 * 60 * 60 * 1000) / 60000) * 60000;
          if (offer) {
            const existingTimes = new Set(offer.slots.map((s) => s.startMs));
            while (existingTimes.has(candidateMs)) {
              candidateMs += 60 * 60 * 1000;
            }
          }
          const res = Domain.addSlotToOffer(ui.state, {
            mentorId: member.id,
            offerId,
            startMs: candidateMs,
            nowMs: Date.now(),
          });
          if (!res.ok) {
            showInlineFeedback(res.error, 'error');
            showToast(res.error, 'error');
            return;
          }
          ui.state = res.state;
          showToast(res.message, 'success');
          renderAll();
        });
      });
    }

    const leaderboard = Domain.getTopMentors(ui.state, nowMs);
    els.mentorLeaderboardContainer.innerHTML = `
      <div class="table-wrap" style="margin-top:10px">
        <table class="data-table">
          <thead>
            <tr>
              <th>#</th>
              <th>Mentor</th>
              <th>Completed</th>
              <th>Earned</th>
              <th>Rating</th>
            </tr>
          </thead>
          <tbody>
            ${leaderboard
              .map(
                (m, idx) => `
                <tr>
                  <td><strong>${idx + 1}</strong></td>
                  <td>${escapeHtml(m.name)}</td>
                  <td>${m.completedCount}</td>
                  <td>+${m.earnedCredits} cr</td>
                  <td>${m.avgRating > 0 ? `★ ${m.avgRating.toFixed(1)}` : '—'}</td>
                </tr>
              `
              )
              .join('')}
          </tbody>
        </table>
      </div>
    `;
  }

  function handleCompleteBooking(bookingId) {
    clearInlineFeedback();
    const member = Domain.getActiveMember(ui.state);
    const result = Domain.completeBooking(ui.state, {
      bookingId,
      actorMemberId: member.id,
      nowMs: Date.now(),
    });
    if (!result.ok) {
      showInlineFeedback(result.error, 'error');
      showToast(result.error, 'error');
      return;
    }
    ui.state = result.state;
    showInlineFeedback(result.message, 'success');
    showToast(result.message, 'success');
    renderAll();
  }

  function clearMarketplaceFilters() {
    ui.filters = {
      search: '',
      category: 'All',
      level: 'All',
      sortBy: 'rating_desc',
    };
    els.filterSearchInput.value = '';
    els.filterCategorySelect.value = 'All';
    els.filterLevelSelect.value = 'All';
    els.filterSortSelect.value = 'rating_desc';
    renderMarketplace();
  }

  function populateStaticDropdowns() {
    Seed.CATEGORIES.forEach((cat) => {
      els.filterCategorySelect.add(new Option(cat, cat));
      els.offerCategorySelect.add(new Option(cat, cat));
    });
    Seed.LEVELS.forEach((lvl) => {
      els.filterLevelSelect.add(new Option(lvl, lvl));
      els.offerLevelSelect.add(new Option(lvl, lvl));
    });
    els.offerSlotDatetime.value = toLocalDatetimeInputValue(Date.now() + 3 * 60 * 60 * 1000);
  }

  function renderAll() {
    renderRollNumber();
    renderMemberSwitcher();
    renderNavBadges();
    renderHeroMemberCard();
    renderMarketplace();
    renderBookingModule();
    renderWallet();
    renderSessions();
    renderMentorDesk();
  }

  function bindEvents() {
    els.mobileMenuBtn?.addEventListener('click', () => {
      const isOpen = els.sidebarAside.classList.contains('open');
      setSidebarOpen(!isOpen);
    });
    els.sidebarBackdrop?.addEventListener('click', () => setSidebarOpen(false));

    document.querySelectorAll('.nav-tab').forEach((btn) => {
      btn.addEventListener('click', () => switchView(btn.dataset.view));
    });
    document.querySelectorAll('[data-jump]').forEach((btn) => {
      btn.addEventListener('click', () => switchView(btn.dataset.jump));
    });

    els.memberSwitcher.addEventListener('change', (e) => {
      const res = Domain.setActiveMember(ui.state, e.target.value);
      if (!res.ok) {
        showToast(res.error, 'error');
        return;
      }
      ui.state = res.state;
      ui.lastKnownBalance = null;
      ui.selectedSlotId = null;
      ui.lastBookingConfirmation = null;
      ui.draftSlotsMs = [];
      clearInlineFeedback();
      const active = Domain.getActiveMember(ui.state);
      showToast(`Switched active member to ${active.name}.`, 'success');
      renderAll();
    });

    els.themeSelect.addEventListener('change', (e) => {
      applyTheme(e.target.value);
    });

    els.resetDemoBtn.addEventListener('click', () => {
      ui.state = Domain.resetState(Date.now());
      ui.lastKnownBalance = null;
      ui.selectedOfferId = null;
      ui.selectedSlotId = null;
      ui.lastBookingConfirmation = null;
      ui.draftSlotsMs = [];
      ui.pendingRatings = {};
      clearMarketplaceFilters();
      clearInlineFeedback();
      showToast('Demo data restored to initial seed state in localStorage.', 'success');
      renderAll();
    });

    els.rollBadgeBtn.addEventListener('click', () => {
      els.rollModalInput.value = ui.state.rollNumber || Seed.ROLL_NUMBER;
      if (typeof els.rollModal.showModal === 'function') {
        els.rollModal.showModal();
      }
    });
    els.rollModalCancel.addEventListener('click', () => {
      els.rollModal.close();
    });
    els.rollModalForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const res = Domain.setRollNumber(ui.state, els.rollModalInput.value);
      if (!res.ok) {
        showToast(res.error, 'error');
        return;
      }
      ui.state = res.state;
      els.rollModal.close();
      showToast(res.message, 'success');
      renderRollNumber();
    });

    els.filterSearchInput.addEventListener('input', (e) => {
      ui.filters.search = e.target.value;
      renderMarketplace();
    });
    els.filterCategorySelect.addEventListener('change', (e) => {
      ui.filters.category = e.target.value;
      renderMarketplace();
    });
    els.filterLevelSelect.addEventListener('change', (e) => {
      ui.filters.level = e.target.value;
      renderMarketplace();
    });
    els.filterSortSelect.addEventListener('change', (e) => {
      ui.filters.sortBy = e.target.value;
      renderMarketplace();
    });
    els.clearFiltersBtn.addEventListener('click', clearMarketplaceFilters);

    els.bookingOfferSelect.addEventListener('change', (e) => {
      ui.selectedOfferId = e.target.value;
      ui.selectedSlotId = null;
      ui.lastBookingConfirmation = null;
      clearInlineFeedback();
      renderBookingModule();
    });
    els.confirmBookingBtn.addEventListener('click', handleConfirmBooking);

    els.ledgerTypeFilter.addEventListener('change', (e) => {
      ui.ledgerTypeFilter = e.target.value;
      renderWallet();
    });
    els.exportCsvBtn.addEventListener('click', () => {
      const member = Domain.getActiveMember(ui.state);
      const csv = Domain.exportLedgerCsv(ui.state, member.id);
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `skillswap-ledger-${member.id}.csv`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      showToast(`Exported ledger CSV for ${member.name}.`, 'success');
    });

    document.querySelectorAll('#sessions-status-tabs .pill-tab').forEach((btn) => {
      btn.addEventListener('click', () => {
        ui.sessionsStatusFilter = btn.dataset.status;
        renderSessions();
      });
    });
    els.toggleCalendarViewBtn.addEventListener('click', () => {
      ui.sessionsCalendarMode = !ui.sessionsCalendarMode;
      renderSessions();
    });

    els.addDraftSlotBtn.addEventListener('click', () => {
      const raw = els.offerSlotDatetime.value;
      if (!raw) {
        showToast('Choose a date and time before adding a slot.', 'error');
        return;
      }
      const parsedMs = new Date(raw).getTime();
      if (!Number.isFinite(parsedMs) || parsedMs <= Date.now()) {
        showToast('Time slot must be strictly in the future.', 'error');
        return;
      }
      if (!ui.draftSlotsMs.includes(parsedMs)) {
        ui.draftSlotsMs.push(parsedMs);
        renderDraftSlots();
      } else {
        showToast('That time slot is already in your list.', 'error');
      }
    });

    document.querySelectorAll('.quick-slot-presets [data-offset-hours]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const hrs = Number(btn.dataset.offsetHours);
        const ms = Math.round((Date.now() + hrs * 60 * 60 * 1000) / 60000) * 60000;
        if (!ui.draftSlotsMs.includes(ms)) {
          ui.draftSlotsMs.push(ms);
          renderDraftSlots();
        }
      });
    });

    els.createOfferForm.addEventListener('submit', (e) => {
      e.preventDefault();
      clearInlineFeedback();
      const member = Domain.getActiveMember(ui.state);
      const res = Domain.createOffer(ui.state, {
        mentorId: member.id,
        title: els.offerTitleInput.value,
        description: els.offerDescriptionInput.value,
        category: els.offerCategorySelect.value,
        level: els.offerLevelSelect.value,
        durationMinutes: Number(els.offerDurationSelect.value),
        creditCost: Number(els.offerCostInput.value),
        slotTimesMs: ui.draftSlotsMs,
        nowMs: Date.now(),
      });

      if (!res.ok) {
        showInlineFeedback(res.error, 'error');
        showToast(res.error, 'error');
        return;
      }

      ui.state = res.state;
      els.createOfferForm.reset();
      els.offerDurationSelect.value = '60';
      els.offerCostInput.value = '2';
      els.offerSlotDatetime.value = toLocalDatetimeInputValue(Date.now() + 3 * 60 * 60 * 1000);
      ui.draftSlotsMs = [];
      showInlineFeedback(res.message, 'success');
      showToast(res.message, 'success');
      renderAll();
    });

    // Keep relative time labels and 2h/start-time indicators fresh every 30s
    if (typeof global.setInterval === 'function') {
      global.setInterval(() => {
        renderNavBadges();
        if (ui.currentView === 'sessions') renderSessions();
        if (ui.currentView === 'booking') renderBookingModule();
        if (ui.currentView === 'mentor') renderMentorDesk();
      }, 30000);
    }
  }

  function cacheElements() {
    els.sidebarAside = document.getElementById('sidebar-aside');
    els.sidebarBackdrop = document.getElementById('sidebar-backdrop');
    els.mobileMenuBtn = document.getElementById('mobile-menu-btn');

    els.headerRollNumber = document.getElementById('header-roll-number');
    els.heroRollNumber = document.getElementById('hero-roll-number');
    els.rollBadgeBtn = document.getElementById('roll-badge-btn');
    els.rollModal = document.getElementById('roll-modal');
    els.rollModalForm = document.getElementById('roll-modal-form');
    els.rollModalInput = document.getElementById('roll-modal-input');
    els.rollModalCancel = document.getElementById('roll-modal-cancel');

    els.memberSwitcher = document.getElementById('member-switcher');
    els.themeSelect = document.getElementById('theme-select');
    els.resetDemoBtn = document.getElementById('reset-demo-btn');

    els.navBalanceBadge = document.getElementById('nav-balance-badge');
    els.navSessionsBadge = document.getElementById('nav-sessions-badge');
    els.navMentorBadge = document.getElementById('nav-mentor-badge');

    els.toastRegion = document.getElementById('toast-region');
    els.inlineFeedback = document.getElementById('inline-feedback');
    els.heroMemberCard = document.getElementById('hero-member-card');

    els.marketplaceCount = document.getElementById('marketplace-count');
    els.filterSearchInput = document.getElementById('filter-search-input');
    els.filterCategorySelect = document.getElementById('filter-category-select');
    els.filterLevelSelect = document.getElementById('filter-level-select');
    els.filterSortSelect = document.getElementById('filter-sort-select');
    els.clearFiltersBtn = document.getElementById('clear-filters-btn');
    els.recommendationsStrip = document.getElementById('recommendations-strip');
    els.marketplaceGrid = document.getElementById('marketplace-grid');

    els.bookingOfferSelect = document.getElementById('booking-offer-select');
    els.bookingOfferDetails = document.getElementById('booking-offer-details');
    els.bookingGuardSummary = document.getElementById('booking-guard-summary');
    els.bookingSlotsList = document.getElementById('booking-slots-list');
    els.bookingSelectionPreview = document.getElementById('booking-selection-preview');
    els.confirmBookingBtn = document.getElementById('confirm-booking-btn');
    els.bookingConfirmationCard = document.getElementById('booking-confirmation-card');

    els.walletSummaryCards = document.getElementById('wallet-summary-cards');
    els.ledgerTypeFilter = document.getElementById('ledger-type-filter');
    els.walletLedgerContainer = document.getElementById('wallet-ledger-container');
    els.exportCsvBtn = document.getElementById('export-csv-btn');

    els.toggleCalendarViewBtn = document.getElementById('toggle-calendar-view-btn');
    els.sessionsListContainer = document.getElementById('sessions-list-container');

    els.createOfferForm = document.getElementById('create-offer-form');
    els.offerTitleInput = document.getElementById('offer-title-input');
    els.offerCategorySelect = document.getElementById('offer-category-select');
    els.offerLevelSelect = document.getElementById('offer-level-select');
    els.offerDurationSelect = document.getElementById('offer-duration-select');
    els.offerCostInput = document.getElementById('offer-cost-input');
    els.offerDescriptionInput = document.getElementById('offer-description-input');
    els.offerSlotDatetime = document.getElementById('offer-slot-datetime');
    els.addDraftSlotBtn = document.getElementById('add-draft-slot-btn');
    els.draftSlotsList = document.getElementById('draft-slots-list');
    els.mentorBookingsContainer = document.getElementById('mentor-bookings-container');
    els.mentorOffersContainer = document.getElementById('mentor-offers-container');
    els.mentorLeaderboardContainer = document.getElementById('mentor-leaderboard-container');
  }

  document.addEventListener('DOMContentLoaded', () => {
    cacheElements();
    initTheme();
    ui.state = Domain.loadState(Date.now());
    populateStaticDropdowns();
    bindEvents();
    renderAll();
  });
})(window);
