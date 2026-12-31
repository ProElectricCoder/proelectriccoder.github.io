#pragma once

#include "core.h"

#include <QMainWindow>
#include <QVector>
#include <atomic>
#include <functional>

class QComboBox;
class QLabel;
class QProgressBar;
class QPushButton;
class QTableWidget;
class QThread;

class MainWindow : public QMainWindow {
    Q_OBJECT
public:
    MainWindow();
    void setUpTools();   // locate FFmpeg, offer the download, test NVENC

protected:
    void dragEnterEvent(QDragEnterEvent *event) override;
    void dropEvent(QDropEvent *event) override;
    void closeEvent(QCloseEvent *event) override;

private:
    struct Item {
        QString path;
        core::Kind kind = core::Kind::Other;
        core::MediaInfo info;
        bool probed = false, done = false;
    };

    void addPaths(const QStringList &paths);
    void probePending();
    void start();
    void runInBackground(std::function<void()> work, std::function<void()> then);
    void setBusy(bool busy);
    void setCell(int row, int column, const QString &text);
    void showToolStatus();

    core::Tools tools;
    QVector<Item> items;
    QThread *worker = nullptr;
    std::atomic<bool> cancel{false};

    QTableWidget *table;
    QComboBox *preset, *video, *audio, *image;
    QPushButton *addFiles, *addFolder, *clear, *startButton, *cancelButton, *getFfmpeg;
    QProgressBar *progress;
    QLabel *status;
};
