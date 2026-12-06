import { useEffect, useState } from 'react';
import { supabase } from '../supabase.js';

/** Vets (and owners/admins who see patients) for assigning appointments, plus the clinic's time zone. */
export default function useClinicStaff(clinicId) {
  const [state, setState] = useState({ vets: [], tz: 'Asia/Manila', types: [], loading: true });
  useEffect(() => {
    let off = false;
    Promise.all([
      supabase.from('clinic_members').select('user_id, role, profiles(full_name)')
        .eq('clinic_id', clinicId).eq('is_active', true).in('role', ['veterinarian', 'owner', 'admin']),
      supabase.from('clinics').select('timezone').eq('id', clinicId).maybeSingle(),
      supabase.from('appointment_types').select('id, name, duration_minutes, price, is_active, online_booking')
        .eq('clinic_id', clinicId).order('position'),
    ]).then(([m, c, t]) => {
      if (off) return;
      const vets = (m.data ?? [])
        .map((x) => ({ id: x.user_id, name: x.profiles?.full_name || 'Unnamed', role: x.role }))
        .sort((a, b) => (a.role === 'veterinarian' ? 0 : 1) - (b.role === 'veterinarian' ? 0 : 1) || a.name.localeCompare(b.name));
      setState({ vets, tz: c.data?.timezone ?? 'Asia/Manila', types: t.data ?? [], loading: false });
    });
    return () => { off = true; };
  }, [clinicId]);
  return state;
}
