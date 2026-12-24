/*
 * 智办 AI · macOS 按需启动代理
 *
 * launchd 通过 Sockets 配置监听 localhost:3001；当 Office 插件首次访问时，
 * launchd 才运行本程序，并把监听 socket 传给本程序。
 * 本程序在后台启动真正的 HTTPS Node 服务（127.0.0.1:39870），
 * 然后在这些已连接的 TCP 上做透明转发（不终止 TLS）。
 * 这样不会在登录时启动 Node，也不再依赖终端常驻。
 *
 * 编译：cc -O2 -Wall -Wextra -o launchd-proxy macos-launchd-proxy.c
 */

#include <arpa/inet.h>
#include <errno.h>
#include <fcntl.h>
#include <launch.h>
#include <netinet/in.h>
#include <poll.h>
#include <signal.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/socket.h>
#include <sys/types.h>
#include <sys/wait.h>
#include <unistd.h>

#define BACKEND_PORT 39870
#define MAX_LISTENERS 8
#define RELAY_BUFFER_SIZE 16384
#define RELAY_IDLE_TIMEOUT_MS 300000

static volatile sig_atomic_t g_stop = 0;
static pid_t g_backend_pid = 0;
static char *g_start_script = NULL;

static void handle_stop(int signal_number) {
	setenv("ZHIBAN_LAST_SIGNAL", "1", 1);
	(void)signal_number;
	g_stop = 1;
}

static void reap_children(void) {
	int status;
	pid_t pid;
	while ((pid = waitpid(-1, &status, WNOHANG)) > 0) {
		if (pid == g_backend_pid) {
			g_backend_pid = 0;
		}
	}
}

static int connect_backend_once(void) {
	struct sockaddr_in addr;
	memset(&addr, 0, sizeof(addr));
	addr.sin_family = AF_INET;
	addr.sin_port = htons(BACKEND_PORT);
	addr.sin_addr.s_addr = htonl(INADDR_LOOPBACK);

	int fd = socket(AF_INET, SOCK_STREAM, 0);
	if (fd < 0) return -1;
	if (connect(fd, (struct sockaddr *)&addr, sizeof(addr)) == 0) {
		return fd;
	}
	close(fd);
	return -1;
}

static int wait_for_backend(int attempts) {
	for (int attempt = 0; attempt < attempts; attempt++) {
		int fd = connect_backend_once();
		if (fd >= 0) return fd;
		usleep(100000);
	}
	return -1;
}

static int start_backend_if_needed(void) {
	/* 快速探测：后端已经运行时直接复用（例如上一进程遗留）。 */
	int probe = connect_backend_once();
	if (probe >= 0) {
		close(probe);
		return 0;
	}
	if (g_backend_pid > 0) {
		/* 上一次连接触发的后端可能还在启动中。 */
		probe = wait_for_backend(50);
		if (probe >= 0) {
			close(probe);
			return 0;
		}
	}

	if (g_start_script == NULL) {
		fprintf(stderr, "zhiban-proxy: missing start script argument\n");
		return -1;
	}

	pid_t pid = fork();
	if (pid < 0) {
		perror("zhiban-proxy: fork backend");
		return -1;
	}
	if (pid == 0) {
		/* 子进程：成为新的会话，设置内部端口并启动原有 HTTPS 服务。 */
		setsid();
		setenv("PORT", "39870", 1);
		setenv("HOST", "127.0.0.1", 1);
		unsetenv("HTTPS");
		execl("/bin/sh", "sh", g_start_script, (char *)NULL);
		perror("zhiban-proxy: exec start.sh");
		_exit(127);
	}
	g_backend_pid = pid;

	probe = wait_for_backend(100);
	if (probe >= 0) {
		close(probe);
		return 0;
	}
	fprintf(stderr, "zhiban-proxy: backend did not become ready\n");
	return -1;
}

static int write_all(int fd, const char *buffer, size_t length) {
	while (length > 0) {
		ssize_t written = write(fd, buffer, length);
		if (written < 0) {
			if (errno == EINTR) continue;
			return -1;
		}
		buffer += written;
		length -= (size_t)written;
	}
	return 0;
}

/* 在客户端 socket 与后端 socket 之间双向转发字节，不接触 TLS 内容。 */
static void relay_connection(int client_fd, int backend_fd) {
	struct pollfd pfds[2];
	pfds[0].fd = client_fd;
	pfds[0].events = POLLIN;
	pfds[1].fd = backend_fd;
	pfds[1].events = POLLIN;

	for (;;) {
		int ready = poll(pfds, 2, RELAY_IDLE_TIMEOUT_MS);
		if (ready == 0) break;
		if (ready < 0) {
			if (errno == EINTR) {
				if (g_stop) break;
				continue;
			}
			break;
		}
		for (int i = 0; i < 2; i++) {
			if (pfds[i].fd < 0) continue;
			if (pfds[i].revents & (POLLIN | POLLHUP | POLLERR | POLLNVAL)) {
				char buffer[RELAY_BUFFER_SIZE];
				ssize_t count = read(pfds[i].fd, buffer, sizeof(buffer));
				if (count > 0) {
					int target = pfds[1 - i].fd;
					if (target < 0 || write_all(target, buffer, (size_t)count) != 0) {
						goto done;
					}
				} else {
					/* 一端关闭写方向时，把 FIN 透传给另一端。 */
					if (pfds[1 - i].fd >= 0) shutdown(pfds[1 - i].fd, SHUT_WR);
					pfds[i].fd = -1;
					pfds[i].events = 0;
				}
			}
		}
		if (pfds[0].fd < 0 && pfds[1].fd < 0) break;
		/* 已经半边关闭，且另一方向无更多事件时会由下一次 poll 结束。 */
	}

done:
	if (client_fd >= 0) close(client_fd);
	if (backend_fd >= 0) close(backend_fd);
}

int main(int argc, char **argv) {
	if (argc < 2) {
		fprintf(stderr, "usage: %s /path/to/start.sh\n", argv[0]);
		return 2;
	}
	g_start_script = argv[1];

	signal(SIGPIPE, SIG_IGN);
	signal(SIGTERM, handle_stop);
	signal(SIGINT, handle_stop);

	int *socket_fds = NULL;
	size_t socket_count = 0;
	int rc = launch_activate_socket("Listener", &socket_fds, &socket_count);
	if (rc != 0 || socket_count == 0) {
		fprintf(stderr, "zhiban-proxy: launch_activate_socket failed (%d, errno=%d)\n", rc, errno);
		return 1;
	}
	if (socket_count > MAX_LISTENERS) {
		fprintf(stderr, "zhiban-proxy: too many listening sockets (%zu)\n", socket_count);
		socket_count = MAX_LISTENERS;
	}

	struct pollfd listeners[MAX_LISTENERS];
	for (size_t i = 0; i < socket_count; i++) {
		listeners[i].fd = socket_fds[i];
		listeners[i].events = POLLIN;
	}
	free(socket_fds);

	fprintf(stderr, "zhiban-proxy: ready, waiting for Office plugin connections on %zu socket(s)\n", socket_count);

	while (!g_stop) {
		int ready = poll(listeners, (nfds_t)socket_count, 1000);
		reap_children();
		if (ready <= 0) continue;

		for (size_t i = 0; i < socket_count; i++) {
			if (!(listeners[i].revents & POLLIN)) continue;
			int client_fd = accept(listeners[i].fd, NULL, NULL);
			if (client_fd < 0) {
				if (errno != EINTR && errno != EAGAIN) perror("zhiban-proxy: accept");
				continue;
			}

			if (start_backend_if_needed() != 0) {
				/* 给浏览器一个明确的连接关闭，下一次连接会重试启动后端。 */
				close(client_fd);
				continue;
			}
			int backend_fd = connect_backend_once();
			if (backend_fd < 0) {
				close(client_fd);
				continue;
			}

			pid_t relay_pid = fork();
			if (relay_pid == 0) {
				/* 中继子进程不保留其他监听 socket。 */
				for (size_t j = 0; j < socket_count; j++) {
					if (listeners[j].fd != client_fd) close(listeners[j].fd);
				}
				relay_connection(client_fd, backend_fd);
				_exit(0);
			}
			close(client_fd);
			close(backend_fd);
			if (relay_pid < 0) perror("zhiban-proxy: fork relay");
		}
	}

	if (g_backend_pid > 0) {
		kill(g_backend_pid, SIGTERM);
	}
	for (size_t i = 0; i < socket_count; i++) {
		close(listeners[i].fd);
	}
	reap_children();
	return 0;
}
