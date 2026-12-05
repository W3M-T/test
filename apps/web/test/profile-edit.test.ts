import { describe, expect, it } from 'vitest';
import { avatarPath, BIO_MAX, bioLength, bioProblem, cleanBio, photoProblem, removePhoto, saveBio, savePhoto, type ProfileClient } from '@/lib/profile-edit';

const UID = '11111111-2222-3333-4444-555555555555';

function fake(opts: { uploadError?: string; updateError?: string; files?: string[] } = {}) {
  const files = new Set(opts.files ?? []);
  const updates: Record<string, unknown>[] = [];
  const sb: ProfileClient = {
    from: () => ({
      update: (patch) => ({
        eq: async () => {
          if (opts.updateError) return { error: { message: opts.updateError } };
          updates.push(patch);
          return { error: null };
        },
      }),
    }),
    storage: {
      from: () => ({
        upload: async (path) => {
          if (opts.uploadError) return { error: { message: opts.uploadError } };
          files.add(path);
          return { error: null };
        },
        getPublicUrl: (path) => ({ data: { publicUrl: `https://ref.supabase.co/storage/v1/object/public/avatars/${path}` } }),
        list: async (folder) => ({ data: [...files].filter((f) => f.startsWith(`${folder}/`)).map((f) => ({ name: f.slice(folder.length + 1) })), error: null }),
        remove: async (paths) => { paths.forEach((p) => files.delete(p)); return { error: null }; },
      }),
    },
  };
  return { sb, files, updates };
}

describe('bio', () => {
  it('trims, keeps one blank line at most, and treats empty as no bio', () => {
    expect(cleanBio('  Dad of three.  ')).toBe('Dad of three.');
    expect(cleanBio('a\r\n\r\n\r\n\r\nb')).toBe('a\n\nb');
    expect(cleanBio('   ')).toBeNull();
  });
  it('counts emoji as one character, like the database', () => {
    expect(bioLength('👶🍼')).toBe(2);
    expect(bioProblem('👶'.repeat(BIO_MAX))).toBeNull();
    expect(bioProblem('x'.repeat(BIO_MAX + 1))).toMatch(/160 characters \(161 now\)/);
  });
  it('saves the cleaned bio, refuses an over-long one without calling the database', async () => {
    const f = fake();
    expect(await saveBio(f.sb, UID, '  Mom of two  ')).toEqual({ ok: true });
    expect(f.updates).toEqual([{ bio: 'Mom of two' }]);
    expect(await saveBio(f.sb, UID, '')).toEqual({ ok: true });
    expect(f.updates[1]).toEqual({ bio: null });
    expect((await saveBio(f.sb, UID, 'x'.repeat(200))).ok).toBe(false);
    expect(f.updates).toHaveLength(2);
  });
});

describe('profile photo', () => {
  it('accepts common photo types under 20 MB only', () => {
    expect(photoProblem({ type: 'image/jpeg', size: 3_000_000 })).toBeNull();
    expect(photoProblem({ type: 'image/heic', size: 3_000_000 })).toBeNull();
    expect(photoProblem({ type: 'image/gif', size: 1000 })).toMatch(/JPEG, PNG or WebP/);
    expect(photoProblem({ type: 'image/png', size: 30 * 1024 * 1024 })).toMatch(/too big/);
  });

  it('uses the same file naming as the phone app, inside the person’s own folder', () => {
    expect(avatarPath(UID, 1733400000000)).toBe(`${UID}/avatar-1733400000000.jpg`);
    // matches the database guard: avatars/<uid>/[A-Za-z0-9._-]{1,128}
    expect(avatarPath(UID, 1).split('/')[1]).toMatch(/^[A-Za-z0-9._-]{1,128}$/);
  });

  it('uploads, points the profile at it and deletes older photos', async () => {
    const f = fake({ files: [`${UID}/avatar-1.jpg`, `${UID}/avatar-2.jpg`, 'someone-else/avatar-9.jpg'] });
    const r = await savePhoto(f.sb, UID, new Blob(['jpeg']), 3);
    expect(r).toMatchObject({ ok: true, url: `https://ref.supabase.co/storage/v1/object/public/avatars/${UID}/avatar-3.jpg` });
    expect(f.updates).toEqual([{ avatar_url: r.url }]);
    expect([...f.files].sort()).toEqual([`${UID}/avatar-3.jpg`, 'someone-else/avatar-9.jpg']);
  });

  it('cleans up the upload if the profile refuses it, and reports upload errors', async () => {
    const refused = fake({ updateError: 'Profile photos must be uploaded through Poddn.' });
    expect(await savePhoto(refused.sb, UID, new Blob(['x']), 5)).toEqual({ ok: false, message: 'Profile photos must be uploaded through Poddn.' });
    expect(refused.files.size).toBe(0);
    expect(await savePhoto(fake({ uploadError: 'The object exceeded the maximum allowed size' }).sb, UID, new Blob(['x'])))
      .toMatchObject({ ok: false, message: 'The object exceeded the maximum allowed size' });
  });

  it('removes the photo from the profile and deletes the files', async () => {
    const f = fake({ files: [`${UID}/avatar-3.jpg`] });
    expect(await removePhoto(f.sb, UID)).toEqual({ ok: true });
    expect(f.updates).toEqual([{ avatar_url: null }]);
    expect(f.files.size).toBe(0);
  });
});
