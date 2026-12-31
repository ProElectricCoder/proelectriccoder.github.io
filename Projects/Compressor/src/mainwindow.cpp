#include "mainwindow.h"
#include "ffmpegsetup.h"

#include <QCloseEvent>
#include <QComboBox>
#include <QDirIterator>
#include <QDragEnterEvent>
#include <QFileDialog>
#include <QHBoxLayout>
#include <QHeaderView>
#include <QLabel>
#include <QLocale>
#include <QMimeData>
#include <QProgressBar>
#include <QPushButton>
#include <QSet>
#include <QStatusBar>
#include <QTableWidget>
#include <QThread>
#include <QVBoxLayout>

namespace {
enum Column { Name, Type, Codec, Before, After, State };

QString sizeText(qint64 bytes) { return QLocale().formattedDataSize(bytes); }
}

MainWindow::MainWindow()
{
    setWindowTitle("Compressor");
    resize(960, 560);
    setAcceptDrops(true);

    auto *central = new QWidget;
    auto *layout = new QVBoxLayout(central);
    setCentralWidget(central);

    auto *buttons = new QHBoxLayout;
    addFiles = new QPushButton("Add files");
    addFolder = new QPushButton("Add folder");
    clear = new QPushButton("Clear");
    getFfmpeg = new QPushButton("Get FFmpeg");
    getFfmpeg->hide();
    for (QPushButton *b : {addFiles, addFolder, clear}) buttons->addWidget(b);
    buttons->addStretch();
    buttons->addWidget(getFfmpeg);
    layout->addLayout(buttons);

    table = new QTableWidget(0, 6);
    table->setHorizontalHeaderLabels({"File", "Type", "Detected codec", "Before", "After", "Status"});
    table->horizontalHeader()->setSectionResizeMode(Name, QHeaderView::Stretch);
    table->horizontalHeader()->setSectionResizeMode(State, QHeaderView::Stretch);
    table->setEditTriggers(QAbstractItemView::NoEditTriggers);
    table->setSelectionBehavior(QAbstractItemView::SelectRows);
    table->verticalHeader()->hide();
    layout->addWidget(table);

    auto *options = new QHBoxLayout;
    const auto combo = [&](const QString &label, const QStringList &entries) {
        auto *box = new QComboBox;
        box->addItems(entries);
        options->addWidget(new QLabel(label));
        options->addWidget(box);
        return box;
    };
    // Entry order matches the enums in core.h.
    preset = combo("Preset", {"Smallest (best compression)", "Balanced", "Fastest (uses NVENC)"});
    preset->setCurrentIndex(1);
    video = combo("Video", {"Auto", "H.264", "HEVC", "AV1"});
    audio = combo("Audio", {"Auto", "Opus", "AAC", "MP3", "FLAC (lossless)"});
    image = combo("Image", {"Auto", "AVIF", "WebP", "JPEG"});
    options->addStretch();
    layout->addLayout(options);

    auto *bottom = new QHBoxLayout;
    progress = new QProgressBar;
    progress->setValue(0);
    startButton = new QPushButton("Compress");
    cancelButton = new QPushButton("Cancel");
    cancelButton->setEnabled(false);
    bottom->addWidget(progress, 1);
    bottom->addWidget(startButton);
    bottom->addWidget(cancelButton);
    layout->addLayout(bottom);

    status = new QLabel;
    statusBar()->addWidget(status);

    connect(addFiles, &QPushButton::clicked, this, [this] { addPaths(QFileDialog::getOpenFileNames(this, "Add files")); });
    connect(addFolder, &QPushButton::clicked, this, [this] {
        const QString dir = QFileDialog::getExistingDirectory(this, "Add folder");
        if (!dir.isEmpty()) addPaths({dir});
    });
    connect(clear, &QPushButton::clicked, this, [this] { items.clear(); table->setRowCount(0); progress->setValue(0); });
    connect(startButton, &QPushButton::clicked, this, &MainWindow::start);
    connect(cancelButton, &QPushButton::clicked, this, [this] { cancel = true; });
    connect(getFfmpeg, &QPushButton::clicked, this, &MainWindow::setUpTools);
}

void MainWindow::setUpTools()
{
    if (worker) return;
    tools = ffmpegsetup::locate();
    if (!tools.ready() && ffmpegsetup::downloadWithPrompt(this)) tools = ffmpegsetup::locate();
    getFfmpeg->setVisible(!tools.ready());
    status->setText("Checking FFmpeg and NVENC...");
    auto found = std::make_shared<core::Tools>(tools);
    runInBackground([found] { ffmpegsetup::inspect(*found); }, [this, found] {
        tools = *found;
        showToolStatus();
        for (Item &item : items) item.probed = item.info.ok;
        probePending();
    });
}

void MainWindow::showToolStatus()
{
    if (!tools.ready())
        status->setText("FFmpeg not found: only lossless file compression is available");
    else if (tools.nvenc.isEmpty())
        status->setText("FFmpeg ready. NVENC not available, the CPU will be used");
    else
        status->setText("FFmpeg ready. NVENC: " + tools.nvenc.join(", "));
}

void MainWindow::runInBackground(std::function<void()> work, std::function<void()> then)
{
    cancel = false;
    setBusy(true);
    worker = QThread::create(std::move(work));
    connect(worker, &QThread::finished, this, [this, then] {
        worker->deleteLater();
        worker = nullptr;
        setBusy(false);
        then();
    });
    worker->start();
}

void MainWindow::setBusy(bool busy)
{
    for (QWidget *w : std::initializer_list<QWidget *>{addFiles, addFolder, clear, startButton, getFfmpeg, preset, video, audio, image})
        w->setEnabled(!busy);
    cancelButton->setEnabled(busy);
    setAcceptDrops(!busy);
}

void MainWindow::setCell(int row, int column, const QString &text)
{
    auto *cell = new QTableWidgetItem(text);
    cell->setToolTip(text);
    table->setItem(row, column, cell);
}

void MainWindow::addPaths(const QStringList &paths)
{
    QStringList files;
    for (const QString &path : paths) {
        if (!QFileInfo(path).isDir()) { files << path; continue; }
        QDirIterator it(path, QDir::Files | QDir::NoSymLinks, QDirIterator::Subdirectories);
        while (it.hasNext()) files << it.next();
    }
    QSet<QString> known;
    for (const Item &item : items) known.insert(item.path);
    for (const QString &file : files) {
        const QFileInfo info(file);
        if (!info.isFile() || known.contains(info.absoluteFilePath())) continue;
        known.insert(info.absoluteFilePath());
        const Item item{info.absoluteFilePath(), core::detectKind(file)};
        const int row = table->rowCount();
        table->insertRow(row);
        items << item;
        setCell(row, Name, info.fileName());
        setCell(row, Type, core::kindName(item.kind));
        setCell(row, Before, sizeText(info.size()));
    }
    probePending();
}

void MainWindow::probePending()
{
    if (worker || !tools.ready()) return;
    const QVector<Item> snapshot = items;
    const core::Tools t = tools;
    runInBackground([this, snapshot, t] {
        for (int row = 0; row < snapshot.size() && !cancel; ++row) {
            const Item &item = snapshot[row];
            if (item.probed || item.kind == core::Kind::Other || item.kind == core::Kind::Zstd) continue;
            const core::MediaInfo info = core::probe(item.path, t);
            QMetaObject::invokeMethod(this, [this, row, info] {
                items[row].info = info;
                items[row].probed = true;
                setCell(row, Codec, info.ok ? info.describe() : "unreadable");
            });
        }
    }, [] {});
}

void MainWindow::start()
{
    if (worker || items.isEmpty()) return;
    const core::Options o{core::Preset(preset->currentIndex()), core::VideoCodec(video->currentIndex()),
                          core::AudioFormat(audio->currentIndex()), core::ImageFormat(image->currentIndex())};
    const QVector<Item> snapshot = items;
    const core::Tools t = tools;
    progress->setRange(0, snapshot.size());
    progress->setValue(0);
    runInBackground([this, snapshot, o, t] {
        for (int row = 0; row < snapshot.size() && !cancel; ++row) {
            const Item &item = snapshot[row];
            if (!item.done) {
                QMetaObject::invokeMethod(this, [this, row] { setCell(row, State, "Working..."); });
                const core::MediaInfo info = item.probed ? item.info : core::probe(item.path, t);
                const core::Result r = core::compress(item.path, item.kind, info, o, t, cancel);
                QMetaObject::invokeMethod(this, [this, row, r] {
                    items[row].done = r.ok;
                    setCell(row, State, r.message);
                    if (r.ok && !r.skipped) setCell(row, After, sizeText(r.after));
                });
            }
            QMetaObject::invokeMethod(this, [this, row] { progress->setValue(row + 1); });
        }
    }, [this] { showToolStatus(); });
}

void MainWindow::dragEnterEvent(QDragEnterEvent *event)
{
    if (event->mimeData()->hasUrls()) event->acceptProposedAction();
}

void MainWindow::dropEvent(QDropEvent *event)
{
    QStringList paths;
    for (const QUrl &url : event->mimeData()->urls())
        if (url.isLocalFile()) paths << url.toLocalFile();
    addPaths(paths);
}

void MainWindow::closeEvent(QCloseEvent *event)
{
    if (worker) {
        cancel = true;
        worker->wait();
    }
    event->accept();
}
