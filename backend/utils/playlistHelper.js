/**
 * Builds the canonical Socket.IO / REST playback payload for a display,
 * supporting both multi-item ordered playlists and legacy single-media broadcasts.
 */
async function getDisplayPlaybackPayload(executor, displayIdentifier) {
  const [rows] = await executor.execute(
    `SELECT d.*,
            m.original_name AS content_name,
            m.file_type,
            m.file_path,
            m.mime_type,
            b.broadcast_id AS current_broadcast_code,
            b.title AS current_broadcast_title,
            b.broadcast_type AS current_broadcast_type,
            b.loop_playlist,
            b.image_duration
     FROM displays d
     LEFT JOIN media m ON d.current_content_id = m.id
     LEFT JOIN broadcasts b ON d.current_broadcast_id = b.id
     WHERE d.display_id = ?`,
    [displayIdentifier]
  );

  if (rows.length === 0) return null;
  const display = rows[0];

  let playlist = [];
  if (display.current_broadcast_id) {
    const [itemRows] = await executor.execute(
      `SELECT bpi.sort_order,
              bpi.duration_seconds,
              m.id AS mediaId,
              m.original_name AS mediaName,
              m.file_type AS fileType,
              m.file_path AS filePath,
              m.mime_type AS mimeType
       FROM broadcast_playlist_items bpi
       JOIN media m ON bpi.media_id = m.id
       WHERE bpi.broadcast_id = ?
       ORDER BY bpi.sort_order ASC, bpi.id ASC`,
      [display.current_broadcast_id]
    );

    if (itemRows.length > 0) {
      playlist = itemRows.map((item, idx) => ({
        index: idx,
        sortOrder: item.sort_order,
        mediaId: item.mediaId,
        mediaName: item.mediaName,
        fileType: item.fileType,
        filePath: item.filePath,
        mimeType: item.mimeType,
        durationSeconds: item.duration_seconds || null
      }));
    }
  }

  // Fallback for single-media or individual broadcasts without rows in broadcast_playlist_items
  if (playlist.length === 0 && display.current_content_id && display.file_path) {
    playlist = [
      {
        index: 0,
        sortOrder: 0,
        mediaId: display.current_content_id,
        mediaName: display.content_name,
        fileType: display.file_type,
        filePath: display.file_path,
        mimeType: display.mime_type,
        durationSeconds: null
      }
    ];
  }

  const firstItem = playlist[0] || null;
  const loopPlaylist = display.loop_playlist === undefined || display.loop_playlist === null
    ? true
    : Boolean(display.loop_playlist);
  const imageDuration = Number(display.image_duration) > 0 ? Number(display.image_duration) : 10;

  return {
    display,
    playback: firstItem
      ? {
          displayId: display.display_id,
          broadcastId: display.current_broadcast_code || null,
          broadcastDbId: display.current_broadcast_id || null,
          broadcastTitle: display.current_broadcast_title || null,
          broadcastType: display.current_broadcast_type || 'group',
          loopPlaylist,
          imageDuration,
          playlist,
          mediaId: firstItem.mediaId,
          mediaName: firstItem.mediaName,
          fileType: firstItem.fileType,
          filePath: firstItem.filePath,
          mimeType: firstItem.mimeType
        }
      : {
          displayId: display.display_id,
          mediaId: null,
          playlist: [],
          loopPlaylist,
          imageDuration
        }
  };
}

module.exports = { getDisplayPlaybackPayload };
