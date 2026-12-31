#include "ffmpegsetup.h"

#include <QCoreApplication>
#include <QCryptographicHash>
#include <QDir>
#include <QEventLoop>
#include <QFile>
#include <QFileInfo>
#include <QMessageBox>
#include <QNetworkAccessManager>
#include <QNetworkReply>
#include <QProcess>
#include <QProgressDialog>
#include <QStandardPaths>

namespace ffmpegsetup {
namespace {

const QString kBase = "https://github.com/BtbN/FFmpeg-Builds/releases/download/latest/";
const QString kZip = "ffmpeg-master-latest-win64-gpl.zip";

QByteArray run(const QString &program, const QStringList &args, bool *ok = nullptr)
{
    QProcess process;
    process.start(program, args);
    const bool finished = process.waitForFinished(20000);
    if (!finished) process.kill();
    if (ok) *ok = finished && process.exitStatus() == QProcess::NormalExit && process.exitCode() == 0;
    return process.readAllStandardOutput();
}

// Streams the URL into a file. Returns an empty string on success.
QString fetch(const QString &url, const QString &path, QProgressDialog &progress)
{
    QFile file(path);
    if (!file.open(QIODevice::WriteOnly)) return file.errorString();
    QNetworkAccessManager network;
    QNetworkRequest request{QUrl(url)};
    request.setTransferTimeout(60000);
    QNetworkReply *reply = network.get(request);
    bool writeFailed = false;
    QEventLoop loop;
    QObject::connect(reply, &QNetworkReply::readyRead, [&] {
        const QByteArray data = reply->readAll();
        if (file.write(data) != data.size()) { writeFailed = true; reply->abort(); }
    });
    QObject::connect(reply, &QNetworkReply::downloadProgress, [&](qint64 done, qint64 total) {
        if (total > 0) progress.setValue(int(done * 100 / total));
    });
    QObject::connect(&progress, &QProgressDialog::canceled, reply, &QNetworkReply::abort);
    QObject::connect(reply, &QNetworkReply::finished, &loop, &QEventLoop::quit);
    loop.exec();
    const QString error = writeFailed ? file.errorString()
                        : reply->error() != QNetworkReply::NoError ? reply->errorString() : QString();
    delete reply;
    return error;
}

QString install(QProgressDialog &progress)
{
    const QDir dir(installDir());
    if (!dir.mkpath(".")) return "Cannot write to " + dir.path();
    const QString zip = dir.filePath(kZip), sums = dir.filePath("checksums.sha256");

    progress.setLabelText("Downloading FFmpeg...");
    QString error = fetch(kBase + kZip, zip, progress);
    if (error.isEmpty()) error = fetch(kBase + "checksums.sha256", sums, progress);
    if (!error.isEmpty()) return error;

    QByteArray expected;
    QFile sumFile(sums);
    if (sumFile.open(QIODevice::ReadOnly))
        for (const QByteArray &line : sumFile.readAll().split('\n'))
            if (line.trimmed().endsWith(kZip.toUtf8())) expected = line.left(64).toLower();
    QFile zipFile(zip);
    QCryptographicHash hash(QCryptographicHash::Sha256);
    if (!zipFile.open(QIODevice::ReadOnly) || !hash.addData(&zipFile)) return "Cannot read the download";
    zipFile.close();
    if (expected.isEmpty() || hash.result().toHex() != expected)
        return "Checksum mismatch. The download was not used.";

    progress.setLabelText("Unpacking...");
    // Windows 10 and later ship tar.exe, which reads zip files.
    const QString tar = qEnvironmentVariable("SystemRoot", "C:\\Windows") + "\\System32\\tar.exe";
    QProcess process;
    process.start(tar, {"-xf", QDir::toNativeSeparators(zip), "-C", QDir::toNativeSeparators(dir.path()),
                        "--strip-components=2", "*/bin/ffmpeg.exe", "*/bin/ffprobe.exe"});
    if (!process.waitForFinished(300000) || process.exitCode() != 0) return "Could not unpack the download";
    return {};
}

}

QString installDir()
{
    return QCoreApplication::applicationDirPath() + "/ffmpeg";
}

core::Tools locate()
{
    core::Tools t;
    const auto find = [](const QString &name) {
        const QString local = QStandardPaths::findExecutable(name, {installDir(), QCoreApplication::applicationDirPath()});
        return local.isEmpty() ? QStandardPaths::findExecutable(name) : local;
    };
    t.ffmpeg = find("ffmpeg");
    t.ffprobe = find("ffprobe");
    return t;
}

void inspect(core::Tools &tools)
{
    tools.encoders.clear();
    tools.nvenc.clear();
    if (!tools.ready()) return;
    for (const QByteArray &line : run(tools.ffmpeg, {"-hide_banner", "-encoders"}).split('\n')) {
        const QList<QByteArray> words = line.simplified().split(' ');
        if (words.size() > 1) tools.encoders << QString::fromUtf8(words[1]);
    }
    // Being listed does not mean the graphics card can do it, so encode a few frames.
    for (const QString &encoder : {QString("h264_nvenc"), QString("hevc_nvenc"), QString("av1_nvenc")}) {
        if (!tools.encoders.contains(encoder)) continue;
        bool ok = false;
        run(tools.ffmpeg, {"-hide_banner", "-loglevel", "error", "-f", "lavfi", "-i", "color=size=320x240:duration=0.2",
                           "-c:v", encoder, "-pix_fmt", "yuv420p", "-f", "null", "-"}, &ok);
        if (ok) tools.nvenc << encoder;
    }
}

bool downloadWithPrompt(QWidget *parent)
{
#ifndef Q_OS_WIN
    QMessageBox::information(parent, "FFmpeg", "Install FFmpeg with your package manager, then restart the app.");
    return false;
#else
    const auto answer = QMessageBox::question(parent, "FFmpeg is needed",
        "Video, audio and image compression need FFmpeg, which was not found.\n\n"
        "Download it now (well over 100 MB) from github.com/BtbN/FFmpeg-Builds into\n"
        + QDir::toNativeSeparators(installDir()) + "?");
    if (answer != QMessageBox::Yes) return false;

    QProgressDialog progress("Downloading FFmpeg...", "Cancel", 0, 100, parent);
    progress.setWindowModality(Qt::WindowModal);
    progress.setMinimumDuration(0);
    progress.setAutoClose(false);
    progress.setAutoReset(false);
    const QString error = install(progress);
    const bool cancelled = progress.wasCanceled();
    progress.close();
    QFile::remove(installDir() + "/" + kZip);
    QFile::remove(installDir() + "/checksums.sha256");
    if (!error.isEmpty() && !cancelled) QMessageBox::warning(parent, "FFmpeg", error);
    return error.isEmpty() && locate().ready();
#endif
}

}
