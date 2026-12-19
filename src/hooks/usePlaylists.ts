import { useEffect } from 'react';
import { supabase } from '../lib/supabase';
import { useLibraryStore, type Playlist } from '../store/useLibraryStore';
import type { Song } from '../store/usePlayerStore';
import { logUserEvent } from '../services/musicEngine';
import toast from 'react-hot-toast';

/** Convert "m:ss" or "h:mm:ss" duration string to total seconds (int). */
function durationToSeconds(dur: string): number {
  if (!dur) return 0;
  const parts = dur.split(':').map(Number);
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  return parts[0] || 0;
}

/** Convert integer seconds back to "m:ss" display string. */
function secondsToDuration(sec: number | null | undefined): string {
  if (!sec || sec <= 0) return '0:00';
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${s.toString().padStart(2, '0')}`;
}

export const usePlaylists = () => {
  const { user, playlists, setPlaylists, addPlaylist, removePlaylist, renamePlaylist } = useLibraryStore();

  useEffect(() => {
    if (!user) {
      setPlaylists([]);
      return;
    }

    const fetchPlaylists = async () => {
      try {
        // Try new schema (playlists + playlist_tracks) first, fall back to legacy playlist_songs
        let data: any[] | null = null;
        const primary = await (supabase as any)
          .from('playlists')
          .select('*, playlist_tracks(*), playlist_songs(*)')
          .eq('user_id', user.id)
          .order('created_at', { ascending: false });

        if (!primary.error) {
          data = primary.data;
        } else {
          const fallback = await supabase
            .from('playlists')
            .select('*, playlist_songs(*)')
            .eq('user_id', user.id)
            .order('created_at', { ascending: false });
          if (fallback.error) throw fallback.error;
          data = fallback.data;
        }

        const formattedPlaylists: Playlist[] = (data || []).map((p: any) => {
          const rawTracks = Array.isArray(p.playlist_tracks) && p.playlist_tracks.length > 0
            ? p.playlist_tracks.map((pt: any) => ({
                videoId: pt.id || `${pt.artist_name}::${pt.track_name}`,
                title: pt.track_name,
                artist: pt.artist_name,
                thumbnail: pt.album_art || '',
                previewUrl: pt.preview_url || '',
                streamUrl: pt.preview_url || '',
                duration: '0:30',
              } as Song))
            : (p.playlist_songs || [])
                .sort((a: any, b: any) => (a.position || 0) - (b.position || 0))
                .map((ps: any) => ({
                  videoId: ps.song_id,
                  title: ps.title,
                  artist: ps.artist,
                  thumbnail: ps.thumbnail || '',
                  duration: secondsToDuration(ps.duration),
                } as Song));

          return {
            id: p.id,
            user_id: p.user_id,
            name: p.title || p.name || 'Untitled Playlist',
            created_at: p.created_at,
            songs: rawTracks,
          };
        });

        setPlaylists(formattedPlaylists);
      } catch (err) {
        console.error('[usePlaylists] Failed to fetch playlists:', err);
      }
    };

    fetchPlaylists();
  }, [user, setPlaylists]);

  const createNewPlaylist = async (name: string) => {
    if (!user) {
      toast.error('Please login to create a playlist');
      return;
    }

    const tempId = crypto.randomUUID ? crypto.randomUUID() : `pl-${Date.now()}`;
    const optimisticPlaylist: Playlist = {
      id: tempId,
      user_id: user.id,
      name,
      created_at: new Date().toISOString(),
      songs: []
    };

    try {
      const { data, error } = await supabase
        .from('playlists')
        .insert({ user_id: user.id, name })
        .select();

      if (error) {
        console.error('[createNewPlaylist] Supabase insert error:', error);
        // Fallback to local creation if Supabase RLS/network fails
        addPlaylist(optimisticPlaylist);
        toast.success(`Created playlist "${name}"`);
        return;
      }

      const created = Array.isArray(data) && data.length > 0 ? data[0] : optimisticPlaylist;
      const newPlaylist: Playlist = {
        ...created,
        songs: []
      };

      addPlaylist(newPlaylist);
      toast.success(`Created playlist "${name}"`);
    } catch (err: any) {
      console.error('[createNewPlaylist] Exception:', err);
      // Ensure optimistic creation succeeds for seamless user UX
      addPlaylist(optimisticPlaylist);
      toast.success(`Created playlist "${name}"`);
    }
  };

  const deletePlaylist = async (id: string) => {
    try {
      // Optimistic delete
      removePlaylist(id);
      
      const { error } = await supabase
        .from('playlists')
        .delete()
        .eq('id', id);
        
      if (error) throw error;
      toast.success('Playlist deleted');
    } catch (err: any) {
      toast.error(err.message || 'Failed to delete playlist');
      // In a real app we'd fetch to revert
    }
  };

  const rename = async (id: string, newName: string) => {
    try {
      renamePlaylist(id, newName);
      const { error } = await supabase
        .from('playlists')
        .update({ name: newName })
        .eq('id', id);
        
      if (error) throw error;
    } catch (err: any) {
      toast.error(err.message || 'Failed to rename playlist');
    }
  };

  const addSongToPlaylist = async (playlistId: string, song: Song) => {
    if (!user) return;
    
    try {
      // Try inserting into playlist_tracks (001_init.sql schema), fallback to playlist_songs
      const trackInsert = await (supabase as any)
        .from('playlist_tracks')
        .insert({
          playlist_id: playlistId,
          track_name: song.title,
          artist_name: song.artist,
          album_art: song.thumbnail || null,
          preview_url: song.previewUrl || song.streamUrl || null,
        });

      if (trackInsert.error) {
        const { data: existing } = await supabase
          .from('playlist_songs')
          .select('id')
          .eq('playlist_id', playlistId)
          .eq('song_id', song.videoId)
          .maybeSingle();

        if (existing) {
          toast.error('Song already in playlist');
          return;
        }

        const { error } = await supabase
          .from('playlist_songs')
          .insert({
            playlist_id: playlistId,
            song_id: song.videoId,
            title: song.title,
            artist: song.artist,
            thumbnail: song.thumbnail || null,
            duration: durationToSeconds(song.duration),
            position: playlists.find(p => p.id === playlistId)?.songs?.length || 0
          });
        if (error) throw error;
      }

      logUserEvent(user.id, 'added_to_playlist', song.title, song.artist);
      toast.success(`Added to playlist`);

      setPlaylists(playlists.map(p => {
        if (p.id === playlistId) {
          return { ...p, songs: [...(p.songs || []), song] };
        }
        return p;
      }));
    } catch (err: any) {
      toast.error(err.message || 'Failed to add song');
    }
  };

  const removeSongFromPlaylist = async (playlistId: string, songId: string) => {
    try {
      const targetPlaylist = playlists.find((p) => p.id === playlistId);
      const targetSong = targetPlaylist?.songs?.find((s) => s.videoId === songId);

      await (supabase as any)
        .from('playlist_tracks')
        .delete()
        .eq('playlist_id', playlistId)
        .eq('id', songId);

      if (targetSong) {
        await (supabase as any)
          .from('playlist_tracks')
          .delete()
          .eq('playlist_id', playlistId)
          .eq('track_name', targetSong.title)
          .eq('artist_name', targetSong.artist);
      }

      await supabase
        .from('playlist_songs')
        .delete()
        .eq('playlist_id', playlistId)
        .eq('song_id', songId);
      
      setPlaylists(playlists.map(p => {
        if (p.id === playlistId) {
          return { ...p, songs: (p.songs || []).filter(s => s.videoId !== songId) };
        }
        return p;
      }));
      toast.success('Removed from playlist');
    } catch (err: any) {
      toast.error(err.message || 'Failed to remove song');
    }
  };

  return { playlists, createNewPlaylist, deletePlaylist, rename, addSongToPlaylist, removeSongFromPlaylist };
};
