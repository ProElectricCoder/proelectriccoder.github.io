"""encode.py — picks the fastest working H.264 encoder (GPU when there is one) and builds the ffmpeg commands."""
import shutil
import subprocess

# (name, extra ffmpeg arguments). Order = preference.
CANDIDATES = [
    ('h264_nvenc',        ['-preset', 'p5', '-rc', 'vbr', '-cq', '18', '-b:v', '0']),      # NVIDIA
    ('h264_videotoolbox', ['-q:v', '75']),                                                 # Apple
    ('h264_amf',          ['-quality', 'quality', '-rc', 'cqp', '-qp_i', '18', '-qp_p', '20']),  # AMD
    ('h264_qsv',          ['-preset', 'slow', '-global_quality', '18']),                  # Intel
    ('libx264',           ['-preset', 'veryfast', '-crf', '16']),                          # CPU, always works
]


def ffmpeg_path():
    path = shutil.which('ffmpeg')
    if not path:
        try:                                   # `pip install imageio-ffmpeg` ships a ready-made binary
            import imageio_ffmpeg
            path = imageio_ffmpeg.get_ffmpeg_exe()
        except Exception:
            path = None
    if not path:
        raise SystemExit(
            'ffmpeg was not found, so nothing was rendered.\n'
            '  Windows:  winget install Gyan.FFmpeg      (then close and reopen the terminal)\n'
            '  macOS:    brew install ffmpeg\n'
            '  Linux:    sudo apt install ffmpeg\n'
            '  or:       pip install imageio-ffmpeg\n'
            'Check with:  ffmpeg -version')
    return path


def _works(ff, name):
    """True when this encoder really runs on this machine (listing it is not enough)."""
    cmd = [ff, '-v', 'error', '-f', 'lavfi', '-i', 'color=c=black:s=640x360:d=0.2:r=30', '-c:v', name, '-pix_fmt', 'yuv420p', '-f', 'null', '-']
    try:
        return subprocess.run(cmd, capture_output=True, timeout=30).returncode == 0
    except Exception:
        return False


def pick_encoder(ff, prefer_gpu=True, force=None):
    if force:
        for name, args in CANDIDATES:
            if name == force:
                return name, args
        raise SystemExit(f'Unknown encoder {force}. Choose one of: ' + ', '.join(n for n, _ in CANDIDATES))
    for name, args in CANDIDATES:
        if name == 'libx264' or (prefer_gpu and _works(ff, name)):
            return name, args
    return CANDIDATES[-1]


def video_cmd(ff, fps, concat_list, out_path, encoder, size):
    """Reads the frame list (concat file with one entry per distinct picture and how long it stays) and writes a
    constant-frame-rate video. Pictures that stay on screen are decoded once and repeated by the fps filter."""
    name, args = encoder
    w, h = size
    return [ff, '-y', '-v', 'error', '-f', 'concat', '-safe', '0', '-i', concat_list,
            '-vf', f'fps={fps},scale={w}:{h}:flags=lanczos,format=yuv420p',
            '-c:v', name, *args, '-r', str(fps), '-movflags', '+faststart', out_path]


def mux_cmd(ff, video, audio, out_path):
    return [ff, '-y', '-v', 'error', '-i', video, '-i', audio, '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k', '-shortest', '-movflags', '+faststart', out_path]
