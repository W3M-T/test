'use client';
/**
 * Kids' privacy and getting help, on your own profile: opens by itself the first time, then from
 * the link under your profile buttons. One of only three places this appears (with the Terms and
 * the Privacy Policy).
 */
import { useEffect, useState } from 'react';
import { GettingHelp, KidsPrivacy } from '@/components/legal/Care';
import { Sheet } from '@/components/Sheet';
import { claimFirstCareNotice } from '@/lib/care';
import { browserSupabase, clientIsDemo } from '@/lib/client-data';

export const CARE_TITLE = 'Kids’ privacy and getting help';

export function CareNotice() {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const sb = clientIsDemo ? null : browserSupabase();
    if (!sb) return;
    let live = true;
    void claimFirstCareNotice(sb).then((first) => { if (live && first) setOpen(true); }, () => undefined);
    return () => { live = false; };
  }, []);
  return (
    <>
      <button type="button" className="care-link" onClick={() => setOpen(true)}>{CARE_TITLE}</button>
      {open && (
        <Sheet title={CARE_TITLE} onClose={() => setOpen(false)}>
          <div className="care">
            <h3>Your kids’ privacy</h3>
            <KidsPrivacy />
            <h3>Getting help</h3>
            <GettingHelp />
          </div>
          <div className="sheet-actions">
            <button type="button" className="btn btn-primary" data-autofocus onClick={() => setOpen(false)}>Got it</button>
          </div>
        </Sheet>
      )}
    </>
  );
}
