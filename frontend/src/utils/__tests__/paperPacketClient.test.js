import { describe, it, expect } from 'vitest';
import { isPaperPacketChartLocked } from '../paperPacketClient.js';

describe('isPaperPacketChartLocked', () => {
  const basePaperClient = {
    id: 101,
    source: 'SCHOOL_UPLOAD',
    status: 'IN_PROCESS',
    client_status_key: 'in_process',
    provider_id: null,
    paper_packet_processed_at: null
  };

  it('locks unassigned unprocessed paper-packet clients in In Process / Packet status', () => {
    expect(isPaperPacketChartLocked(basePaperClient)).toBe(true);
    expect(isPaperPacketChartLocked({ ...basePaperClient, client_status_key: 'packet' })).toBe(true);
  });

  it('does not lock clients once paper_packet_processed_at is set', () => {
    expect(isPaperPacketChartLocked({ ...basePaperClient, paper_packet_processed_at: '2026-12-09T20:00:00Z' })).toBe(false);
  });

  it('never locks clients that already have a provider assigned', () => {
    expect(isPaperPacketChartLocked({ ...basePaperClient, provider_id: 42 })).toBe(false);
    expect(isPaperPacketChartLocked({ ...basePaperClient, provider_assignments: [{ provider_user_id: 42, is_active: true }] })).toBe(false);
    expect(isPaperPacketChartLocked({ ...basePaperClient, assigned_provider_count: 1 })).toBe(false);
  });

  it('does not lock clients already moved to another status like Ready to Schedule, Waitlist, or Current', () => {
    expect(isPaperPacketChartLocked({ ...basePaperClient, client_status_key: 'ready_to_schedule' })).toBe(false);
    expect(isPaperPacketChartLocked({ ...basePaperClient, client_status_key: 'waitlist' })).toBe(false);
    expect(isPaperPacketChartLocked({ ...basePaperClient, client_status_key: 'current' })).toBe(false);
  });

  it('does not lock non-paper digital intake clients', () => {
    expect(isPaperPacketChartLocked({ ...basePaperClient, source: 'PUBLIC_INTAKE_LINK' })).toBe(false);
  });
});
